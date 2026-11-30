"""Download all 8 SOP v3.0 OFL-1.1 3D game fonts into library/fonts (or data cache)."""
from __future__ import annotations
import json
from pathlib import Path
import shutil
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / 'library/manifest.json'


def download_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={'User-Agent': 'Maker-SOP-v3-Font-Downloader/1.0'})
    with urllib.request.urlopen(req, timeout=90) as resp:
        data = resp.read()
    if not data:
        raise ValueError('Empty response: ' + url)
    return data


def main(target_root: Path | None = None) -> int:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding='utf-8'))
    out_base = (target_root or ROOT).resolve()
    fonts = [x for x in manifest.get('items', []) if x.get('kind') == 'font' and x.get('font_path') and x.get('download_url')]
    failed = 0
    for item in fonts:
        dest = out_base / item['font_path']
        if dest.is_file() and dest.stat().st_size > 0:
            print('OK (cached)', item['id'], dest)
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        try:
            raw = download_bytes(item['download_url'])
            if item['download_url'].lower().endswith('.zip'):
                tmp_zip = dest.with_suffix('.zip.part')
                tmp_zip.write_bytes(raw)
                try:
                    with zipfile.ZipFile(tmp_zip) as z:
                        wanted = dest.name.lower()
                        matches = [n for n in z.namelist() if Path(n).name.lower() == wanted and '__MACOSX' not in n]
                        if not matches:
                            raise ValueError(f'Font {dest.name} not found in zip')
                        dest.write_bytes(z.read(matches[0]))
                finally:
                    tmp_zip.unlink(missing_ok=True)
            else:
                part = dest.with_suffix(dest.suffix + '.part')
                part.write_bytes(raw)
                part.replace(dest)
            print('DOWNLOADED', item['id'], f'{dest.stat().st_size / 1024:.1f} KB')
        except Exception as e:
            print('FAILED', item['id'], e)
            failed += 1
    return int(failed > 0)


if __name__ == '__main__':
    raise SystemExit(main())
