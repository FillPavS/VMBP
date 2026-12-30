const RADIO = 'RdDnl.upg';
const STOCK = '0dbd4d97805ed081217640aa7c03a1ff5c856935f118dd4aff2dfc1284db6522';
const STOCK_SCALE = [18,26,34,42,50,58,66,74,82,90,100];
const TABLE = 0x41cc0;
// Independent component identity. Paths, names and archive metadata are untrusted.
const ENTRIES = [
  [RADIO,818208,STOCK],
  ['S19FileDecoder.dll',147456,'b43fc1df21c71fabb40d975328894bcd2ced768453a028f9b2b0050f365aff06'],
  ['SwDnl.cfg',1302,'2a6eea86426ca97fb01506eb48a33d28983b2fe23944ac44c2cf31bb66a3c2c8'],
  ['SwDnl.exe',895488,'4842410c8cf66c6f2789d1d4c7e9a14368c7cf3652f019013b21114ab53745af'],
  ['UppWriterDll.dll',413696,'8dbc99f43d5a66c4bb0639ea0e42bcc83bead7f112ce5dfc83c095923e766752']
];
const txt = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const enc = new TextEncoder();
const hex = data => Array.from(data,x=>x.toString(16).padStart(2,'0')).join('');
const hash = async data => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',data)));
function check(ok,msg='Нарушена структура образа MCU. Сборка остановлена.') {
  if(!ok) throw new Error(msg);
}
const sum = bytes => bytes.reduce((s,v)=>s+v,0);
const xor = bytes => bytes.reduce((s,v)=>s^v,0);
function decodeRecord(row) {
  check(/^S[037](?:[0-9A-F]{2})+$/.test(row));
  const b = Uint8Array.from(row.slice(2).match(/../g),v=>parseInt(v,16));
  check(b[0]+1===b.length && (sum(b)&255)===255);
  return b;
}
function encodeRecord(type,b) {
  b[b.length-1]=~sum(b.subarray(0,-1)) & 255;
  return type+hex(b).toUpperCase();
}
function parseImage(bytes) {
  const rows=txt.decode(bytes).split('\r\n');
  check(bytes.length===818208 && rows.length===10230 && rows[10229]==='');
  check(rows[0].startsWith('S015') && rows[10228]==='S7050004FE6098');
  decodeRecord(rows[10228]);
  const header=decodeRecord(rows[0]), view=new DataView(header.buffer);
  check(txt.decode(header.subarray(9,20))==='TR8005/14 \0' && header[20]===xor(header.subarray(1,19)));
  const image=new Uint8Array(327256);
  let length=0, total=0;
  for(let i=1;i<=10227;i++){
    const rec=decodeRecord(rows[i]);
    check(rows[i].startsWith('S3') && rec[0]>5 && new DataView(rec.buffer).getUint32(1)===length);
    image.set(rec.subarray(5,-1),length);
    length+=rec[0]-5;
    total+=sum(rec.subarray(1,-1));
  }
  check(length===image.length && length===view.getUint32(1) && total===view.getUint32(5));
  return {image,rows,header};
}
function encodeImage(source,image) {
  const rows=source.rows.slice(), h=source.header.slice();
  let total=0;
  for(let i=1;i<=10227;i++){
    const rec=decodeRecord(rows[i]);
    const addr=new DataView(rec.buffer).getUint32(1);
    rec.set(image.subarray(addr,addr+rec[0]-5),5);
    total+=sum(rec.subarray(1,-1));
    rows[i]=encodeRecord('S3',rec);
  }
  new DataView(h.buffer).setUint32(5,total);
  h[20]=xor(h.subarray(1,19));
  rows[0]=encodeRecord('S0',h);
  return enc.encode(rows.join('\r\n'));
}
const unordered=v=>v.some((x,i)=>i>0 && x<=v[i-1]);
function describe(id,values,allowUnordered=false) {
  check(Object.hasOwn(PROFILES,id) && values.length===11);
  const low=values.includes(0.75);
  const test=id==='vmbp_belowone_mmc_test';
  check(!low || id!=='vmbp_stable','У стабильного шаблона минимум 1%.');
  values.forEach((v,i)=>{
    check((Number.isInteger(v)&&v>=1&&v<=100)||v===0.75,'Ступень '+i+' допускает 0,75% или целое число от 1 до 100%.');
    check(!test || i===0 || v!==0.75,'Возврат действует только на ступень 0. Для 0,75% на другой ступени отключите возврат или измените шкалу.');
    check(!low || v!==1,'Значения 0,75% и 1% используют один код MCU. Оставьте в шкале только одно из них.');
  });
  check(allowUnordered || !unordered(values),'Значения должны возрастать.');
  const reset=test?values.findIndex((v,i)=>i>0&&v===23):-1;
  check(!test||reset>0,'Для возврата на 23% задайте 23 на одной из ступеней 1–10.');
  return {low,reset,standard:defaults(id).every((v,i)=>values[i]===v)};
}
async function patch(source,id,values=defaults(id),allowUnordered=false) {
  check(await hash(source)===STOCK,'Требуется исходный Radio 4120.');
  const original=parseImage(source), image=original.image.slice();
  check(STOCK_SCALE.every((x,i)=>image[TABLE+i]===x));
  if(id==='STOCK')return source.slice();
  const {low,reset,standard}=describe(id,values,allowUnordered);
  const ranges=[...PROFILES[id].patches,...AUTO].filter(([p])=> low || p>=0x15830).sort((a,b)=>a[0]-b[0]);
  let end=0x8000;
  for(const [p,h] of ranges) {
    const bytes=Uint8Array.from(h.match(/../g),v=>parseInt(v,16));
    check(p>=end && p+bytes.length<=TABLE);
    image.set(bytes,p);
    end=p+bytes.length;
  }
  if(reset>0){
    check(image[0x1585a]===6 && image[0x1585b]===0x22);
    image[0x1585a]=reset;
  }
  image.set(values.map(n=>n===0.75?1:n),TABLE);
  const bytes=encodeImage(original,image), reread=parseImage(bytes);
  for(let i=0;i<image.length;i++) {
    check(reread.image[i]===image[i]);
    if(image[i]!==original.image[i])check(i>=0x8000 && ((i>=TABLE && i<TABLE+11) ||
        ranges.some(([addr,h])=>i>=addr && i<addr+h.length/2)));
  }
  if(standard)check(await hash(bytes)===PROFILES[id].sha,'Сборка отличается от эталона.');
  return bytes;
}
// Flat ZIP, with a separate UTF-8 note for patched kits only.
function crc32(data) {
  let c=0xffffffff;
  for(const b of data){
    c^=b;
    for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
  }
  return (~c)>>>0;
}
function pack(parts,note) {
  const files=[],central=[];
  const entries=[RADIO,'SwDnl.cfg','SwDnl.exe','S19FileDecoder.dll','UppWriterDll.dll']
    .map(name=>[name,parts[name]]);
  if(note)entries.push(['readme.txt',note]);
  let offset=0,dirSize=0;
  for(const [name,data] of entries) {
    const nm=enc.encode(name), crc=crc32(data);
    for(const dir of [false,true]) {
      const row=new Uint8Array((dir?46:30)+nm.length), v=new DataView(row.buffer);
      const u16=(p,x)=>v.setUint16(p,x,true), u32=(p,x)=>v.setUint32(p,x,true);
      u32(0,dir?0x02014b50:0x04034b50);
      if(dir){u16(4,20);u32(38,0x01800000);u32(42,offset);}
      const p=dir?6:4;
      if(nm.length!==name.length)u16(p+2,0x0800); // UTF-8 in both headers
      u16(p,20);u16(p+8,0x21);
      u32(p+10,crc);u32(p+14,data.length);u32(p+18,data.length);
      u16(p+22,nm.length);
      row.set(nm,row.length-nm.length);
      if(dir){central.push(row);dirSize+=row.length;}
      else files.push(row,data);
    }
    offset+=30+nm.length+data.length;
  }
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,central.length,true);end.setUint16(10,central.length,true);
  end.setUint32(12,dirSize,true);end.setUint32(16,offset,true);
  return new Blob([...files,...central,end],{type:'application/zip'});
}

// Recheck at the output boundary, including the four unmodified files.
async function verifyParts(parts) {
  for (const [name,size,sha] of ENTRIES) {
    const b=parts[name];
    check(b?.length===size && await hash(b)===sha, 'Не прошёл проверку '+name);
  }
  parseImage(parts[RADIO]);
}
