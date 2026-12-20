#!/usr/bin/env python3
"""配信用のフォルダ dist/ を作る（アプリが動くのに必要なファイルだけ）。

    python3 tools/build_dist.py            # dist/ を作り直す
    python3 tools/build_dist.py OUT        # 出力先を変える

配信するのはこの dist/ だけ。content/（正規データ）・tools/・tests/・docs/・supabase/ は配信しない。
配信先は GitHub Pages（配信元を「GitHub Actions」にし、CI のテストを通った dist/ だけを置く）か Cloudflare Pages（v0.70.11）。

入れるもの：index.html・privacy.html・terms.html・manifest.webmanifest・sw.js・css/・js/・vendor/・icons/・data/*.json・data/b/*.json
足すもの　：_headers（セキュリティヘッダー。Cloudflare Pages・Netlify の書式）・robots.txt（検索・収集ツールに読ませない）・
　　　　　　HTML の <meta http-equiv="Content-Security-Policy">（GitHub Pages はヘッダーを付けられないので、CSP は HTML の中にも書く）
確かめること：sw.js の FILES がすべて揃っている、js/ の下の .js がすべて FILES にある、版（VERSION・FILE_VERSION・--archimeda-version・sw.js）が揃っている、data/index.json の全問の本文がちょうど1つずつある（塊のハッシュも一致・前の形のファイルが残っていない）、配信してはいけないものが無い。
"""
import json
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_app_data as BA  # noqa: E402
ROOT = Path(__file__).resolve().parent.parent
PAGES = ['index.html', 'privacy.html', 'terms.html', 'manifest.webmanifest', 'sw.js']
DIRS = ['css', 'js', 'vendor', 'icons']
FORBIDDEN = ['content', 'tools', 'tests', 'docs', 'supabase', '.github', 'README.md']


def supabase_origin():
    m = re.search(r"SUPABASE_URL\s*=\s*'([^']*)'", (ROOT / 'js' / 'config.js').read_text(encoding='utf-8'))
    url = (m.group(1) if m else '').rstrip('/')
    return re.match(r'https://[^/]+', url).group(0) if url else ''


def csp_parts(meta=False):
    supa = supabase_origin()
    # script-src の 'unsafe-eval'：js/parser.js の compile() が new Function で式を関数にするため（グラフ・採点）。
    # style-src の 'unsafe-inline'：画面の HTML と KaTeX が style 属性を使うため。
    parts = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        f"connect-src 'self' {supa}".strip(),
        "manifest-src 'self'",
        "worker-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
    ]
    # meta では frame-ancestors が効かない（ブラウザが警告を出す）ので外す。ほかは同じ
    return [x for x in parts if not (meta and x.startswith('frame-ancestors'))]


META_CSP = '<meta http-equiv="Content-Security-Policy" content="{}">'


def add_meta_csp(path):
    """HTML の <meta charset> の直後に CSP を書く（スクリプトより前に置くため）。"""
    html = path.read_text(encoding='utf-8')
    tag = META_CSP.format('; '.join(csp_parts(meta=True)))
    m = re.search(r'<meta charset="utf-8">\n?', html, re.I)
    if not m:
        raise SystemExit(f'{path.name} に <meta charset="utf-8"> が無い')
    path.write_text(html[:m.end()] + '  ' + tag + '\n' + html[m.end():], encoding='utf-8')


def headers_text():
    csp = '; '.join(csp_parts())
    return f"""/*
  Content-Security-Policy: {csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Robots-Tag: noindex, nofollow, noarchive

/sw.js
  Cache-Control: no-cache

/data/*
  Cache-Control: no-cache
"""


ROBOTS = """# ARCHIMEDA のアプリ本体は検索・収集の対象にしない（利用規約 3. 禁止事項）
User-agent: *
Disallow: /
"""


def build(out):
    out = Path(out)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for f in PAGES:
        shutil.copy2(ROOT / f, out / f)
        if f.endswith('.html'):
            add_meta_csp(out / f)
    for d in DIRS:
        shutil.copytree(ROOT / d, out / d, ignore=shutil.ignore_patterns('.*', '__pycache__'))
    (out / 'data').mkdir()
    for f in sorted((ROOT / 'data').glob('*.json')):
        shutil.copy2(f, out / 'data' / f.name)
    if (ROOT / 'data' / 'b').is_dir():   # 本文の塊（v0.32〜）
        (out / 'data' / 'b').mkdir()
        for f in sorted((ROOT / 'data' / 'b').glob('*.json')):
            shutil.copy2(f, out / 'data' / 'b' / f.name)
    (out / '_headers').write_text(headers_text(), encoding='utf-8')
    (out / 'robots.txt').write_text(ROBOTS, encoding='utf-8')
    return check(out)


def version_problems(out):
    """版がすべて揃っているか：js/app.js の VERSION・各 .js の FILE_VERSION・css/style.css の --archimeda-version・sw.js の VERSION（archimeda-v…）。"""
    out = Path(out)
    bad = []
    m = re.search(r"^const VERSION = '([^']+)';", (out / 'js' / 'app.js').read_text(encoding='utf-8'), re.M)
    if not m:
        return ['js/app.js に VERSION が無い']
    v = m.group(1)
    for p in sorted((out / 'js').rglob('*.js')):
        rel = p.relative_to(out).as_posix()
        if rel == 'js/app.js':
            continue
        f = re.search(r"export const FILE_VERSION = '([^']+)';", p.read_text(encoding='utf-8'))
        if not f:
            bad.append(f'{rel} に FILE_VERSION が無い')
        elif f.group(1) != v:
            bad.append(f'{rel} の FILE_VERSION {f.group(1)} が js/app.js の {v} と違う')
    c = re.search(r"--archimeda-version:\s*'([^']+)'", (out / 'css' / 'style.css').read_text(encoding='utf-8'))
    if not c or c.group(1) != v:
        bad.append(f'css/style.css の --archimeda-version {c.group(1) if c else "（無い）"} が {v} と違う')
    w = re.search(r"const VERSION = 'archimeda-v([^']+)';", (out / 'sw.js').read_text(encoding='utf-8'))
    if not w or w.group(1) != v:
        bad.append(f'sw.js の VERSION {w.group(1) if w else "（無い）"} が {v} と違う')
    return bad


def check(out):
    out = Path(out)
    bad = []
    sw = (out / 'sw.js').read_text(encoding='utf-8')
    files = re.findall(r'"([^"]+)"', sw[sw.index('const FILES'):sw.index('];', sw.index('const FILES'))])
    for f in files:
        if f != './' and not (out / f).exists():
            bad.append(f'sw.js の FILES にある {f} が dist に無い')
    # js/ の下のすべての .js が FILES にあること（オフラインで、読み込んだときに無いファイルを作らない。S2a 工程4）
    listed = set(files)
    for p in sorted((out / 'js').rglob('*.js')):
        rel = p.relative_to(out).as_posix()
        if rel not in listed:
            bad.append(f'{rel} が sw.js の FILES に無い')
    bad += version_problems(out)
    # 一覧の全問の本文が dist にちょうど1つずつあり，塊のハッシュが一覧と合うこと（開発環境では動くのに dist に欠ける，を防ぐ）
    _, _, errs = BA.load_bodies_checked(out / 'data')
    bad += [f'dist/data：{x}' for x in errs]
    for f in FORBIDDEN:
        if (out / f).exists():
            bad.append(f'配信してはいけない {f} が入っている')
    for p in out.rglob('*'):
        if p.suffix in ('.xlsx', '.py', '.pyc', '.mjs', '.cjs', '.sql', '.md'):
            bad.append(f'配信してはいけない種類のファイル {p.relative_to(out)}')
    if 'Content-Security-Policy' not in (out / '_headers').read_text(encoding='utf-8'):
        bad.append('_headers に CSP が無い')
    for f in PAGES:
        if f.endswith('.html'):
            html = (out / f).read_text(encoding='utf-8')
            head = html[:html.lower().find('<script')] if '<script' in html.lower() else html
            if 'http-equiv="Content-Security-Policy"' not in head:
                bad.append(f'{f} に CSP の meta が無い（スクリプトより前に必要）')
            if 'frame-ancestors' in html:
                bad.append(f'{f} の meta に frame-ancestors がある（meta では効かない）')
    n = sum(1 for p in out.rglob('*') if p.is_file())
    size = sum(p.stat().st_size for p in out.rglob('*') if p.is_file())
    return {'files': n, 'bytes': size, 'problems': bad}


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else ROOT / 'dist'
    r = build(out)
    for b in r['problems']:
        print('✗', b)
    print(f"dist：{r['files']}ファイル・{r['bytes'] / 1e6:.1f} MB → {out}")
    sys.exit(1 if r['problems'] else 0)
