"""Independent ZIP reader, component comparison and ARM Thumb checks."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import io
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

PRESETS = {
    'vmbp_stable': 'd398ed41b38d4444840ac1f425cea2046ee5b876d8538d075470aaaa20033bc0',
    'vmbp_belowone_mmc_test': '6aa3dc3e1efcdde46c5222fee06427eabb0b701e48a4ed974d1d216c77969dec',
    'vmbp_belowone': 'e5dc005bfabde5db9a0836eaa804dde86bee2ffa5d67e11d3f661ec87626e400',
}
RADIO = 'RdDnl.upg'
NAMES = [RADIO, 'SwDnl.cfg', 'SwDnl.exe', 'S19FileDecoder.dll', 'UppWriterDll.dll']
NOTE = 'readme.txt'


def require(test, label):
    if not test:
        raise ValueError(label)


def decode(raw):
    rows = raw.split(b'\r\n')
    require(len(raw) == 818208 and len(rows) == 10230 and not rows[-1], 'S-record framing')
    require(rows[0][:4] == b'S015' and rows[-2] == b'S7050004FE6098', 'S0/S7')
    result, total = bytearray(), 0
    for row in rows[:-1]:
        record = bytes.fromhex(row[2:].decode('ascii'))
        require(len(record) == record[0]+1 and sum(record) % 256 == 255, 'S-record checksum')
        if row.startswith(b'S3'):
            require(int.from_bytes(record[1:5], 'big') == len(result), 'address')
            result.extend(record[5:-1])
            total += sum(record[1:-1])
    head = bytes.fromhex(rows[0][2:].decode('ascii'))
    require(len(result) == 327256 and (len(result),total) == struct.unpack('>II', head[1:9]), 'S0 totals')
    x = 0
    for b in head[1:19]:
        x ^= b
    require(head[20] == x, 'S0 XOR')
    return bytes(result)


def rar(parts):
    # Minimal single-volume RAR 4 store fixture, made from the user's local files.
    def header(kind, flags, body):
        raw = struct.pack('<BHH', kind, flags, 7+len(body)) + body
        return struct.pack('<H', zlib.crc32(raw) & 65535) + raw
    buf = bytearray(b'Rar!\x1a\x07\x00'+header(0x73, 0, bytes(6)))
    for name, data in parts.items():
        path = ('folder/'+name).encode()
        info = struct.pack('<IIBIIBBHI', len(data),len(data),2,zlib.crc32(data),
                           0x50210000,20,0x30,len(path),0x20)
        buf.extend(header(0x74,0x8000,info+path)+data)
    return bytes(buf)+header(0x7b,0x4000,b'')


def fixtures(d, parts):
    path = d/'repacked.zip'
    with ZipFile(path,'w',compression=ZIP_DEFLATED) as z:
        z.writestr('old/'+RADIO,bytes(len(parts[RADIO])))
        z.writestr('Примечание.txt', 'Vesta')
        for i,k in enumerate(reversed(NAMES)):
            z.writestr('другая версия/копия/'+str(i)+'/file.bin',parts[k])
    inner = io.BytesIO()
    with ZipFile(inner,'w') as z:
        z.writestr('folder/a.zip',path.read_bytes())
    outer = d/'nested.zip'
    with ZipFile(outer,'w') as z:
        z.writestr('Веста/каталог/архив.zip',inner.getvalue())
    archive = d/'kit.rar'
    archive.write_bytes(rar(parts))
    result = [path,outer,archive]
    folder = d/'firmware'
    folder.mkdir()
    for name,data in parts.items():
        (folder/name).write_bytes(data)
    if shutil.which('tar'):
        seven = d/'sample.7z'
        try:
            subprocess.run(['tar','-acf',str(seven),'-C',str(folder),'.'],check=True,capture_output=True)
            if seven.read_bytes()[:4] == b"7z\xbc\xaf":
                result.append(seven)
        except subprocess.CalledProcessError:
            pass
    if len(result) != 4:
        print('7z fixture skipped (bsdtar with 7z writer not found)')
    return result


def verify(d, parts, emulate):
    nonzero = 'vmbp_belowone_nonzero'
    kit_names = [*PRESETS, 'vmbp_stock', *(k+'_custom' for k in PRESETS), nonzero]
    stock = decode(parts[RADIO])
    for key in kit_names:
        with ZipFile(d/(key+'.zip')) as z:
            expected_names=NAMES+[NOTE]
            require(z.namelist()==expected_names and z.testzip() is None, key+' ZIP/CRC')
            for n in NAMES[1:]:
                require(z.read(n)==parts[n],key+' '+n)
            raw = z.read(RADIO)
            data=z.read(NOTE)
            require(data.startswith(b'\xef\xbb\xbf'),key+' UTF-8')
            note=data.decode('utf-8-sig')
            require(note.splitlines()[2:6]==['MCU         | SW          | HW VERSION',
                                             '------------|-------------|-----------',
                                             'TR8005-4120 | 27.0.0.4120 | HW005',
                                             'Основа сборки — Radio 41.20.'],key+' target header')
            require('\n' not in note.replace('\r\n',''),key+' line endings')
            digest=hashlib.sha256(raw).hexdigest()
            for line in (digest,'Штатный загрузчик может принять несовместимую прошивку.',
                         'vmbp_4120_stock.zip',
                         'ВСЕ НАСТРОЙКИ МАГНИТОЛЫ СБРОСЯТСЯ НА ЗНАЧЕНИЯ ПО УМОЛЧАНИЮ.',
                         'на свой страх и риск','Автор не несёт ответственности за возможный ущерб.',
                         'SDHC объёмом 4–32 ГБ, отформатированной в FAT32.',
                         'readme.txt с таблицей совместимости', 'при распространении сборки желательно его сохранить.',
                         'В сервисном меню выберите только Update Radio. Не прерывайте запись.',
                         'Номер MCU останется прежним.', 'Vesta MMC Backlight Patcher','https://pay.cloudtips.ru/p/'):
                require(line in note,key+' missing '+line)
            if key=='vmbp_stock':
                require('Все пять файлов обновления сохранены без изменений.' in note and
                        'Код сборки' not in note and 'Автоматический выбор MCU' not in note,key+' factory note')
            else:
                require(key.removesuffix('_custom').removesuffix('_nonzero') in note and
                        'VMBP-'+digest[:8].upper() in note,key+' build identity')
        image = decode(raw)
        require(image[:0x8000]==stock[:0x8000],key+' boot')
        require(image[0x4ce12:0x4ce22]==stock[0x4ce12:0x4ce22],key+' version')
        scale=[str(i)+'%' for i in image[0x41cc0:0x41ccb]]
        if 'belowone' in key: scale[2 if key==nonzero else 0]='0,75%'
        for i,value in enumerate(scale):
            require(f'  {i:2}    {value}' in note.splitlines(),key+' note scale')
        if key!='vmbp_stock':
            require(f'{scale[8]} и {scale[2]}' in note,key+' note auto')
            if 'mmc_test' in key:
                require(f'на {image[0x1585a]} (23%)' in note,key+' note recovery')
        if key=='vmbp_stock':
            require(raw==parts[RADIO],'stock')
        elif key in PRESETS:
            require(hashlib.sha256(raw).hexdigest()==PRESETS[key],key+' digest')
            print(key,'decoded differences',sum(a!=b for a,b in zip(stock,image)))
            if emulate:
                from emulate import check_image
                check_image(key,parts[RADIO],raw)
        elif key==nonzero:
            require(image[0x41cc0:0x41ccb]==bytes([2,4,1,7,11,16,23,33,48,69,100]),key+' nonzero minimum')
            if emulate:
                from emulate import check_image
                check_image(key,parts[RADIO],raw)
        else:
            expected = bytes([2 if 'stable' in key else 1,3,6,9,13,23,30,40,52,68,99])
            require(image[0x41cc0:0x41ccb]==expected,key+' custom')
            if 'mmc_test' in key:
                require(image[0x1585a]==5,key+' return index')
    print('All eight kits verified independently')


if __name__=='__main__':
    if len(sys.argv)<2:
        sys.exit('python tests/verify.py /path/to/4120.zip [--emulate]')
    with ZipFile(sys.argv[1]) as source:
        original = {name:source.read('4120/'+name) for name in NAMES}
    with tempfile.TemporaryDirectory() as work:
        root=Path(work)
        subprocess.run(['node',str(Path(__file__).with_name('test.mjs')),sys.argv[1],
                        work,*map(str,fixtures(root,original))],check=True)
        verify(root,original,'--emulate' in sys.argv)
