"""Prepare the two offline download assets locally. No GitHub access needed."""
from hashlib import sha256
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
NAME = 'Vesta-MMC-Backlight-Patcher'


def main():
    # This runs build.mjs --check and the offline HTML smoke tests.
    subprocess.run(['node', 'tests/test.mjs'], cwd=ROOT, check=True)
    source = ROOT / 'offline' / (NAME + '.html')
    data = source.read_bytes()
    out = ROOT / 'dist'
    out.mkdir(exist_ok=True)
    html = out / source.name
    archive = out / (NAME + '.zip')
    html.write_bytes(data)
    # One HTML at the root, with a fixed timestamp and portable file attributes.
    entry = ZipInfo(source.name)
    entry.create_system = 0
    entry.external_attr = 0x20
    with ZipFile(archive, 'w') as package:
        package.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(archive) as package:
        if (package.namelist() != [source.name] or package.read(source.name) != data
                or html.read_bytes() != data):
            raise ValueError('Release assets do not match the offline patcher')
    for path in (html, archive):
        print(sha256(path.read_bytes()).hexdigest(), path.relative_to(ROOT))


if __name__ == '__main__':
    main()
