"""Inspect SOP v3.0 3D game font coverage and render dark-HUD specimen sheet."""
from __future__ import annotations
import json
from pathlib import Path
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / 'library/manifest.json'
CJK_SAMPLE = '霓虹快修站升级工位解锁新车型当前收益余额不足请先完成维修任务设置保存返回继续0123456789.,+-:/%Lv'
NUM_SAMPLE = '0123456789.,+-:/%#$xLvSPEEDKMHCOMBOPLAY'


def resolve_font(rel_path: str) -> Path:
    candidates = [ROOT / rel_path, ROOT.parent / 'data/sop-library' / rel_path]
    for p in candidates:
        if p.is_file():
            return p
    raise FileNotFoundError(f'Font not found: {rel_path}')


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding='utf-8'))
    fonts = [x for x in manifest['items'] if x.get('kind') == 'font']
    failed = False
    for item in fonts:
        fpath = resolve_font(item['font_path'])
        sample = NUM_SAMPLE if item.get('script') == 'latin-num' else CJK_SAMPLE
        with TTFont(fpath, lazy=False) as tf:
            cmap = tf.getBestCmap()
            missing = sorted(set(ch for ch in sample if not ch.isspace() and ord(ch) not in cmap))
            item['font_check'] = {
                'status': '0 缺字 · 3D 样本通过' if not missing else '样本文字缺字',
                'glyphs': len(cmap),
                'scope': '3D 常用 UI 文案与数字实测覆盖',
            }
            if missing:
                print('MISSING', item['id'], missing)
                failed = True
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'font_count': len(fonts), 'missing_glyphs': failed}, ensure_ascii=False))
    return int(failed)


if __name__ == '__main__':
    raise SystemExit(main())
