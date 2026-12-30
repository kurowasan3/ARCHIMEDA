#!/usr/bin/env python3
"""問題の原稿（content/source/*.py）→ 正規データ（content/problems/*.json）と検算用データ（content/quality/check.json）

    python3 tools/build_content.py            content/ を作り直し、続けて選択肢と data/ も作り直す
    python3 tools/build_content.py --check    書き出さずに、今のファイルと同じかを確かめる

問題を足す・直すときは content/source/ を編集する（content/problems/ は手で直さない）。
問題 ID は原稿の並び順で決まるので、足すときは分野の最後に書く（途中に入れると、ほかの問題の ID がずれて学習記録と合わなくなる）。
"""
import hashlib
import json
import runpy
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import _dsl  # noqa: E402


def read_source():
    _dsl.PROBLEMS.clear()
    for f in sorted((ROOT / 'content' / 'source').glob('*.py')):
        runpy.run_path(str(f))
    return list(_dsl.PROBLEMS)


def make():
    tax = json.loads((ROOT / 'content' / 'taxonomy.json').read_text(encoding='utf-8'))
    tech = {t['name']: t['id'] for t in json.loads((ROOT / 'content' / 'techniques.json').read_text(encoding='utf-8'))['techniques']}
    by = {f['idPrefix']: f['key'] for f in tax['fields']}
    out, check, errs, values = {f['key']: [] for f in tax['fields']}, {}, [], {}
    for p in read_source():
        if p['prefix'] not in by:
            errs.append(f"{p['id']}: 分野 {p['prefix']} が taxonomy.json に無い")
            continue
        for n in [p['main'], *p['support']]:
            if n not in tech:
                errs.append(f"{p['id']}: 解法カード「{n}」が無い")
        o = {'id': p['id'], 'schema': 'archimeda.problem/1', 'kind': 'written', 'field': by[p['prefix']], 'level': p['level'], 'minutes': p['minutes'], 'value': p['value'],
             'theme': p['theme'], 'statement': {'tex': p['q']}, 'answer': {'tex': p['a']}, 'solutions': [{'id': 'main', 'kind': 'main', 'tex': p['sol']}], 'idea': {'tex': p['key']},
             'grading': {'format': 'archimeda-input/1', 'spec': p['spec']}, 'tags': p['tags'], 'technique_main': p['main'], 'technique_support': p['support'],
             'provenance': {'origin': 'original', 'author': 'ai', 'created': p['created']},
             'quality': {'status': 'published', 'checks': {'recalc': True, 'human': False}, 'verified': False}}
        if p['lab']:
            m, prm, *t = p['lab']
            o['lab'] = {'m': m, 'p': {k: v for k, v in prm.items()}, **({'t': t[0]} if t else {})}
        out[o['field']].append(o)
        # 最後の桁は計算機によって違う（Mac と Linux の pow など）ので、有効数字 12 桁で書く
        check[p['id']] = [c if isinstance(c, str) else repr(float(f'{float(c):.12g}')) for c in p['check']]
    dump = lambda d: json.dumps(d, ensure_ascii=False, indent=1) + '\n'  # noqa: E731
    files = {f'problems/{k}.json': dump(v) for k, v in out.items()}
    files['quality/check.json'] = dump(check)
    return files, errs


def main():
    files, errs = make()
    if errs:
        sys.exit('\n'.join(errs))
    c = ROOT / 'content'
    if '--check' in sys.argv:
        bad = [f for f, s in files.items() if not (c / f).exists() or (c / f).read_text(encoding='utf-8') != s]
        extra = [p.name for p in (c / 'problems').glob('*.json') if f'problems/{p.name}' not in files]
        if bad or extra:
            sys.exit(f'原稿と合わないファイル：{bad + extra} → python3 tools/build_content.py')
        print(f'原稿と content/ は同じ（{sum(len(json.loads(s)) for f, s in files.items() if f.startswith("problems"))}問）')
        return
    for f, s in files.items():
        (c / f).parent.mkdir(parents=True, exist_ok=True)
        (c / f).write_text(s, encoding='utf-8')
    n = sum(len(json.loads(s)) for f, s in files.items() if f.startswith('problems'))
    (c / 'meta.json').write_text(json.dumps({'schema': 'archimeda.content-meta/1', 'source': 'content/source', 'generated': '2026-12-21T00:00:00',
                                             'hash': hashlib.sha256(''.join(files.values()).encode()).hexdigest()[:12]}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{n}問を content/problems/ に書き出しました')
    for cmd in (['node', 'tools/make_choices.mjs'], [sys.executable, 'tools/build_app_data.py']):
        subprocess.run(cmd, cwd=ROOT, check=True)


if __name__ == '__main__':
    main()
