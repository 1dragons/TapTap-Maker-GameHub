"""Targeted SOP v3.0 consistency, asset presence, and isolated project-connection checks."""
from __future__ import annotations
import json
from pathlib import Path
import re
import tempfile
from urllib.parse import unquote, urlsplit
from connect_project import connect

ROOT = Path(__file__).resolve().parents[1]


def run() -> dict:
    checks = []

    def check(name, predicate, detail):
        checks.append({'name': name, 'passed': bool(predicate), 'detail': detail})

    doc_paths = [ROOT / 'README.md', ROOT / 'AGENTS.md'] + list((ROOT / 'docs').rglob('*.md')) + [
        ROOT / 'library/使用与授权.md',
        ROOT / 'samples/garage3d/样例说明.md',
        ROOT / 'samples/teahouse2d/样例说明.md',
    ]
    broken = []
    for path in doc_paths:
        text = path.read_text(encoding='utf-8')
        for href in re.findall(r'\[[^\]]+\]\(([^)]+)\)', text):
            href = href.strip('<>')
            parts = urlsplit(href)
            if parts.scheme or not parts.path:
                continue
            target = (path.parent / unquote(parts.path)).resolve()
            if not target.is_file():
                broken.append({'from': str(path.relative_to(ROOT)), 'target': str(target)})
    check('第一方文档本地链接 0 断链', not broken, broken or f'全部 {len(doc_paths)} 篇文档本地链接有效')

    manifest = json.loads((ROOT / 'library/manifest.json').read_text(encoding='utf-8'))
    check('SOP 版本号对齐 v3.0.0', manifest.get('sop_version') == '3.0.0', manifest.get('sop_version'))

    paradigms = [x for x in manifest['items'] if x.get('kind') == 'paradigm']
    p3d_l = [x for x in paradigms if x.get('dimension') == '3d' and x.get('orientation') == 'landscape']
    p3d_p = [x for x in paradigms if x.get('dimension') == '3d' and x.get('orientation') == 'portrait']
    p2d_l = [x for x in paradigms if x.get('dimension') == '2d' and x.get('orientation') == 'landscape']
    p2d_p = [x for x in paradigms if x.get('dimension') == '2d' and x.get('orientation') == 'portrait']
    missing_p = [x['preview_path'] for x in paradigms if not (ROOT / x['preview_path']).is_file()]
    check(
        '16 大 3D/2D × 横竖屏 UI 范式实图就绪',
        len(p3d_l) == 4 and len(p3d_p) == 4 and len(p2d_l) == 4 and len(p2d_p) == 4 and not missing_p,
        missing_p or '3D横4 + 3D竖4 + 2D横4 + 2D竖4 共 16 张实图齐全',
    )

    fonts = [x for x in manifest['items'] if x.get('kind') == 'font']
    check('8 款 OFL 开源游戏字体清单', len(fonts) == 8 and all(f.get('license') == 'OFL-1.1' and f.get('download_url') for f in fonts), f'{len(fonts)} 款 OFL-1.1 字体')
    check('离线字体总览样张图就绪', (ROOT / 'library/font-specimens.png').is_file(), 'library/font-specimens.png')

    gen3d = json.loads((ROOT / 'samples/garage3d/generation-plan.json').read_text(encoding='utf-8'))
    visuals3d = gen3d.get('visual_artifacts', [])
    missing_v3 = [v['path'] for v in visuals3d if not (ROOT / v['path']).is_file()]
    check('3D 样板《霓虹快修站 3D》5 项可视化落盘', len(visuals3d) == 5 and not missing_v3 and gen3d.get('status') == 'ready', missing_v3 or '5 项 3D 实图/SVG 样板齐全')

    gen2d = json.loads((ROOT / 'samples/teahouse2d/generation-plan.json').read_text(encoding='utf-8'))
    visuals2d = gen2d.get('visual_artifacts', [])
    missing_v2 = [v['path'] for v in visuals2d if not (ROOT / v['path']).is_file()]
    check('2D 与竖屏样板《花屿茶屋 2D》5 项可视化落盘', len(visuals2d) == 5 and not missing_v2 and gen2d.get('status') == 'ready', missing_v2 or '5 项 2D/竖屏实图与 SVG 样板齐全')

    flow = (ROOT / 'docs/流程/总流程.md').read_text(encoding='utf-8')
    stages = [
        line for line in flow.splitlines()
        if line.strip().startswith('| ')
        and not line.strip().startswith('| 阶段')
        and not line.strip().startswith('|---')
        and not line.strip().startswith('| :---')
        and len([c.strip() for c in line.strip().strip('|').split('|')]) == 5
    ]
    check('精简 6 阶段总流程表可解析', len(stages) == 6, f'解析到 {len(stages)} 个阶段')

    with tempfile.TemporaryDirectory(prefix='maker-sop-v3-check-') as temp:
        base = Path(temp).resolve()
        new = base / 'new'
        new.mkdir()
        result = connect(new, ROOT, 'new')
        config = json.loads((new / '.sop/project.json').read_text(encoding='utf-8'))
        check('隔离新项目接入 v3.0.0', result['created'] and config['mode'] == 'new' and config['sop_version'] == '3.0.0', config)

        existing = base / 'existing'
        existing.mkdir()
        original = b'\xef\xbb\xbf# Existing rules\r\nKeep the player save.\r\n'
        (existing / 'AGENTS.md').write_bytes(original)
        (existing / 'save.json').write_text('{"coins":17}', encoding='utf-8')
        connect(existing, ROOT, 'existing')
        after = (existing / 'AGENTS.md').read_bytes()
        check('保留已有规则、BOM 与正式存档', after.startswith(original) and (existing / 'save.json').read_text(encoding='utf-8') == '{"coins":17}', '原字节 100% 保留')

        before = {str(p.relative_to(existing)): p.read_bytes() for p in existing.rglob('*') if p.is_file()}
        repeated = connect(existing, ROOT, 'existing')
        after_files = {str(p.relative_to(existing)): p.read_bytes() for p in existing.rglob('*') if p.is_file()}
        check('重复接入幂等零覆盖', repeated['unchanged'] and before == after_files, '重复接入无改写')

        try:
            connect(existing, ROOT, 'new')
            rejected = False
        except ValueError:
            rejected = True
        check('模式冲突保护不静默覆写', rejected, '冲突时安全中止')

    report = {
        'suite': 'SOP v3.0 consistency and isolated connection checks',
        'checks': checks,
        'passed': sum(x['passed'] for x in checks),
        'failed': sum(not x['passed'] for x in checks),
    }
    return report


if __name__ == '__main__':
    report = run()
    print(json.dumps({'passed': report['passed'], 'failed': report['failed']}, ensure_ascii=False))
    for c in report['checks']:
        status = 'PASS' if c['passed'] else 'FAIL'
        print(f'[{status}] {c["name"]}: {c["detail"]}')
    raise SystemExit(int(report['failed'] > 0))
