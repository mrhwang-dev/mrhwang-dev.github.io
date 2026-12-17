# -*- coding: utf-8 -*-
"""한국어 원본(_src/ko/*.html, 시안 D에서 tools/port_d.py로 가져옴)으로 hwangchiwoong/{,en/,ja/}*.html을 만든다.

사용: python3 _src/build_i18n.py [--segments] [--lastmod YYYY-MM-DD]
  --segments  번역할 한국어 조각(번역표에 없는 것)을 쪽마다 출력만 하고 끝낸다

차례
  1. 원본의 data-live 자리를 비운다(값·datetime·data-live-attr-로 채우는 속성). 값은 마지막에 bake가 언어에 맞게 채운다.
  2. 영어·일본어는 번역표(_src/i18n.py)로 바꾼다. 키는 글 조각 하나(태그 사이 글 전체, 또는 속성 값 전체)와
     정확히 맞아야 한다. 문장 안에 data-live 요소가 끼어 어순이 달라지는 곳은 키와 값에 HTML을 그대로 쓴다
     (비운 data-live 요소 포함, 예: '전국 <span data-live="hub.universities"></span>개 대학, …').
  3. head에 canonical·hreflang·og·twitter·JSON-LD를 넣고, 머리띠 언어 전환(nav.langs)을 쪽·언어에 맞게 다시 쓴다.
  4. 세 언어 쪽 전부에 node tools/live/bake.mjs --data data/live.json 을 돌려 data-live 값을 채운다
     (en·ja는 날짜·어림수가 그 언어 표기로 들어간다). 배포 때 워크플로가 같은 일을 새 값으로 다시 한다.
  5. _src/style.css(+ _src/style-add.css)로 style.css와 일본어용 style-ja.css를, 그리고 sitemap.xml을 만든다.
영어·일본어 쪽에 한글이 남으면(한국어 전환 링크와 JSON-LD 제외) 실패한다.
"""
import argparse, html, json, os, re, subprocess, sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
from i18n import EN, JA  # noqa: E402

SITE = os.path.join(ROOT, 'hwangchiwoong')
SRC = os.path.join(HERE, 'ko')
BASE = 'https://mrhwang-dev.github.io/hwangchiwoong/'
PAGES = ['index.html', 'hub.html', 'works.html', 'network.html', 'column.html']
LANGS = {'ko': ('한국어', ''), 'en': ('English', 'en/'), 'ja': ('日本語', 'ja/')}
LOCALE = {'ko': 'ko_KR', 'en': 'en_US', 'ja': 'ja_JP'}
LANGS_LABEL = {'ko': '언어', 'en': 'Language', 'ja': '言語'}
PERSON = {
    'ko': ('황치웅', '웹 서비스·콘텐츠 기획·운영'),
    'en': ('Chiwoong Hwang', 'Web service and content planning and operations'),
    'ja': ('ファン・チウン', 'ウェブサービス・コンテンツの企画・運営'),
}
# sitemap.xml의 lastmod. 글이나 쪽 구성을 바꿔 다시 공개할 때 고친다(빌드 날짜로 하면 같은 원본에서 결과가 달라진다).
LASTMOD = '2026-12-17'
HANGUL = re.compile('[가-힣ㄱ-ㅎㅏ-ㅣ]')

# 여는 태그(속성 값 안의 '>'도 견딘다)와 속성
OPEN = re.compile(r'<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"\'>/=]+(?:\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s"\'=<>`]+))?)*)\s*(/?)>')
ATTR = re.compile(r'\s+([^\s"\'>/=]+)(?:\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s"\'=<>`]+)))?')


def attrs_of(src):
    return [(m.group(1), m.group(0)) for m in ATTR.finditer(src)]


def blank_live(s):
    """data-live 자리를 비운다: 글자, <time>의 datetime, data-live-attr-X가 채우는 X 속성.
    bake가 언어에 맞게 다시 채우므로, 원본(시안)에 적힌 그날 값과 무관하게 번역표 키가 늘 같다."""
    out, pos = [], 0
    for m in OPEN.finditer(s):
        tag, raw = m.group(1).lower(), m.group(2)
        if 'data-live' not in raw:
            continue
        attrs = attrs_of(raw)
        names = {n.lower() for n, _ in attrs}
        drop = {n[len('data-live-attr-'):] for n in names if n.startswith('data-live-attr-')}
        if tag == 'time' and 'data-live' in names:
            drop.add('datetime')
        kept = ''.join(chunk for n, chunk in attrs if n.lower() not in drop)
        out.append(s[pos:m.start()])
        out.append(f'<{m.group(1)}{kept}{" /" if m.group(3) else ""}>')
        pos = m.end()
        if 'data-live' in names or 'data-live-tpl' in names:
            close = re.compile(r'</' + tag + r'\s*>', re.I).search(s, pos)
            if not close:
                raise SystemExit(f'</{tag}>를 찾지 못했습니다: {s[m.start():m.start() + 80]}')
            if '<' in s[pos:close.start()]:
                raise SystemExit(f'data-live 요소 안에 태그가 있습니다: {s[m.start():close.end()][:120]}')
            pos = close.start()
    out.append(s[pos:])
    return ''.join(out)


def esc_text(t):
    return t.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


def is_html_key(k):
    return '<' in k or '&' in k


def translate(s, table, used):
    """키를 긴 것부터, 글 조각 전체(앞은 '>' 또는 '"', 뒤는 '<' 또는 '"', 사이 공백 허용)와 맞을 때만 바꾼다.
    HTML을 품은 키(또는 &로 된 문자 참조가 있는 키)는 값을 그대로, 아니면 글자로 이스케이프해 넣는다."""
    for ko in sorted(table, key=len, reverse=True):
        val = table[ko]
        rep = val if is_html_key(ko) else esc_text(val)
        pat = re.compile(r'([>"]\s*)' + re.escape(ko) + r'(\s*[<"])')
        s, n = pat.subn(lambda m: m.group(1) + rep + m.group(2), s)
        used[ko] += n
    return s


def segments(s):
    """번역할 한국어 조각: 태그 사이 글, 속성 값. 결과 확인용."""
    s = re.sub(r'<script\b.*?</script>|<style\b.*?</style>', '', s, flags=re.S)
    found = []
    for m in re.finditer(r'>([^<]+)<', s):
        t = m.group(1).strip()
        if HANGUL.search(t):
            found.append(t)
    for m in re.finditer(r'\s[a-z-]+="([^"]*)"', s):
        if HANGUL.search(m.group(1)):
            found.append(m.group(1))
    return found


def page_url(code, page):
    return BASE + LANGS[code][1] + ('' if page == 'index.html' else page)


def rel(cur, target, page):
    """cur 언어의 쪽에서 target 언어의 같은 쪽으로 가는 상대 경로"""
    return ('' if cur == 'ko' else '../') + LANGS[target][1] + page


def lang_nav(code, page):
    links = []
    for c, (label, _) in LANGS.items():
        cur = ' aria-current="page"' if c == code else ''
        links.append(f'<a href="{rel(code, c, page)}" lang="{c}" hreflang="{c}"{cur}>{label}</a>')
    return f'<nav class="langs" aria-label="{LANGS_LABEL[code]}">\n' + '\n'.join(links) + '\n</nav>'


def head_tags(s, code, page):
    """canonical·hreflang·og·twitter·JSON-LD. 제목·설명이 data-live 틀이면 og에도 같은 틀을 달아 bake가 채운다."""
    e = lambda x: html.escape(x, quote=True)
    t = re.search(r'<title([^>]*)>(.*?)</title>', s, re.S)
    tpl = re.search(r'data-live-tpl="([^"]*)"', t.group(1))
    d = re.search(r'<meta name="description"([^>]*)>', s).group(1)
    d_tpl = re.search(r'data-live-attr-content="([^"]*)"', d)
    d_val = re.search(r'\scontent="([^"]*)"', d)

    def meta(prop, text, tmpl):
        if tmpl:  # bake가 content를 채운다
            return f'<meta property="{prop}" data-live-attr-content="{tmpl}">'
        return f'<meta property="{prop}" content="{text}">'
    url = page_url(code, page)
    tags = [f'<link rel="canonical" href="{url}">']
    tags += [f'<link rel="alternate" hreflang="{c}" href="{page_url(c, page)}">' for c in LANGS]
    tags.append(f'<link rel="alternate" hreflang="x-default" href="{page_url("ko", page)}">')
    tags += [f'<meta property="og:type" content="{"website" if page == "index.html" else "article"}">',
             f'<meta property="og:site_name" content="{e(PERSON[code][0])}">',
             meta('og:title', t.group(2).strip(), tpl and tpl.group(1)),
             meta('og:description', d_val.group(1) if d_val else '', d_tpl and d_tpl.group(1)),
             f'<meta property="og:url" content="{url}">',
             f'<meta property="og:image" content="{BASE}img/card-{code}-{page[:-5]}.png">',  # 쪽마다 다른 카드(_시안/D-poster/og/shoot.mjs)
             '<meta property="og:image:width" content="1200">',
             '<meta property="og:image:height" content="630">',
             f'<meta property="og:locale" content="{LOCALE[code]}">']
    tags += [f'<meta property="og:locale:alternate" content="{LOCALE[c]}">' for c in LANGS if c != code]
    tags.append('<meta name="twitter:card" content="summary_large_image">')
    if page == 'index.html':
        ld = {"@context": "https://schema.org", "@type": "Person", "@id": BASE + "#person",
              "name": PERSON[code][0], "alternateName": [PERSON[c][0] for c in PERSON if c != code], "url": url,
              "jobTitle": PERSON[code][1], "email": "mailto:facti301@gmail.com",
              "alumniOf": {"@type": "CollegeOrUniversity", "name": "Chosun University"},
              "sameAs": ["https://www.linkedin.com/in/chiwoong-h-a4b833171/"]}
        tags.append('<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False) + '</script>')
    return '\n'.join(tags)


def check_source(s, page):
    """원본의 머리 구성이 빌드가 기대하는 모양인지 본다(시안이 바뀌면 조용히 틀리지 않게)."""
    for pat, what in ((r'<html lang="ko">', '<html lang="ko">'),
                      (r'<meta name="viewport"[^>]*>', 'viewport meta'),
                      (r'<meta name="theme-color"', 'theme-color'),
                      (r'<nav class="langs"[^>]*>.*?</nav>', 'nav.langs'),
                      (r'<meta name="description"', 'description')):
        n = len(re.findall(pat, s, re.S))
        if n != 1:
            raise SystemExit(f'{page}: {what}이(가) {n}개입니다(1개여야 함)')
    for bad in ('rel="canonical"', 'og:title', 'hreflang="x-default"', 'application/ld+json'):
        if bad in s:
            raise SystemExit(f'{page}: 원본에 {bad}가 이미 있습니다. 빌드가 넣으므로 원본에서 빼십시오')


KO_ONLY = re.compile(r'<([a-z][a-z0-9]*)\b[^>]*\sdata-only="ko"[^>]*>.*?</\1>\n?', re.S)


def drop_ko_only(s):
    """data-only="ko"가 붙은 요소(예: 한국 송금 앱 버튼, 토스 QR)를 영어·일본어 쪽에서 통째로 뺀다.
    같은 태그가 안에 겹쳐 들어가지 않는 요소에만 붙인다(짧은 정규식으로 닫는 태그를 찾기 때문)."""
    return KO_ONLY.sub('', s)


def build(page, src, used):
    check_source(src, page)
    base = re.sub(r'<!--.*?-->\n?', '', src, flags=re.S)   # 시안 작업용 주석은 싣지 않는다
    base = blank_live(base)
    out = {}
    for code in LANGS:
        s = base
        if code != 'ko':
            s = drop_ko_only(s)
            s = translate(s, EN if code == 'en' else JA, used[code])
            s = s.replace('<html lang="ko">', f'<html lang="{code}">', 1)
            s = re.sub(r'((?:src|href|srcset)=")(img|fonts)/', r'\1../\2/', s)
            s = s.replace('href="style.css"', 'href="../style-ja.css"' if code == 'ja' else 'href="../style.css"')
        if code == 'ja':
            s = s.replace('href="../fonts/PretendardVariable.woff2"', 'href="../fonts/PretendardJP-subset.woff2"')
        s = re.sub(r'<nav class="langs"[^>]*>.*?</nav>', lambda m: lang_nav(code, page), s, count=1, flags=re.S)
        s = re.sub(r'(<meta name="viewport"[^>]*>)', lambda m: m.group(1) + '\n' + head_tags(s, code, page), s, count=1)
        out[code] = s
    return out


def no_hangul(s):
    s = re.sub(r'<script type="application/ld\+json">.*?</script>', '', s, flags=re.S)
    s = re.sub(r'<a [^>]*lang="ko"[^>]*>한국어</a>', '', s)
    return HANGUL.findall(s)


def build_css():
    base = open(os.path.join(HERE, 'style.css'), encoding='utf-8').read()
    add_p = os.path.join(HERE, 'style-add.css')
    add = open(add_p, encoding='utf-8').read() if os.path.exists(add_p) else ''
    head = '/* 생성 파일: _src/style.css(시안 D 원본, tools/port_d.py) + _src/style-add.css. 고칠 때는 _src에서 고치고 python3 _src/build_i18n.py */\n'
    css = head + base + ('\n/* ===== _src/style-add.css ===== */\n' + add if add else '')
    open(os.path.join(SITE, 'style.css'), 'w', encoding='utf-8').write(css)

    # 일본어: 글꼴을 Pretendard JP 부분 글꼴로 바꾸고, 한국어용 줄바꿈(keep-all)을 일본어 규칙으로 바꾼다.
    # 바꿀 자리를 못 찾으면 실패한다(시안의 style.css가 바뀌면 여기도 맞춰야 한다).
    ja = css
    swaps = [
        (re.compile(r"@font-face\s*\{[^}]*font-family:\s*'Pretendard';[^}]*\}"),
         "@font-face {\n  font-family: 'PretendardJP';\n  src: url(fonts/PretendardJP-subset.woff2) format('woff2');\n"
         "  font-weight: 45 920;\n  font-style: normal;\n  font-display: swap;\n}"),
        (re.compile(r"--sans:\s*'Pretendard',\s*system-ui,\s*sans-serif;"),
         "--sans: 'PretendardJP', system-ui, sans-serif;"),
        (re.compile(r"word-break:\s*keep-all;\s*overflow-wrap:\s*break-word;"),
         "word-break: normal;\n  word-break: auto-phrase;\n  line-break: strict;\n  overflow-wrap: anywhere;"),
    ]
    for pat, rep in swaps:
        ja, n = pat.subn(rep, ja, count=1)
        if n != 1:
            raise SystemExit(f'style-ja.css: 바꿀 자리를 찾지 못했습니다: {pat.pattern}')
    if "'Pretendard'" in ja:
        raise SystemExit("style-ja.css: 'Pretendard'(한국어 전체 글꼴)가 남아 있습니다")
    open(os.path.join(SITE, 'style-ja.css'), 'w', encoding='utf-8').write(ja)


def build_sitemap(pages, lastmod):
    rows = ['<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    for page in pages:
        alts = ''.join(f'<xhtml:link rel="alternate" hreflang="{c}" href="{page_url(c, page)}"/>' for c in LANGS)
        alts += f'<xhtml:link rel="alternate" hreflang="x-default" href="{page_url("ko", page)}"/>'
        for code in LANGS:
            rows.append(f'<url><loc>{page_url(code, page)}</loc><lastmod>{lastmod}</lastmod>{alts}</url>')
    rows.append('</urlset>')
    open(os.path.join(ROOT, 'sitemap.xml'), 'w', encoding='utf-8').write('\n'.join(rows) + '\n')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--segments', action='store_true')
    ap.add_argument('--lastmod', default=LASTMOD)
    a = ap.parse_args()

    used = {'en': Counter(), 'ja': Counter()}
    built, skipped, written = [], [], []
    for page in PAGES:
        sp = os.path.join(SRC, page)
        src = open(sp, encoding='utf-8').read()
        if '{{LANG}}' in src:   # 아직 시안 D로 바뀌지 않은 옛 신문형 원본: 지금 공개본을 그대로 둔다
            skipped.append(page)
            continue
        outs = build(page, src, used)
        if a.segments:
            for code in ('en', 'ja'):
                left = list(dict.fromkeys(segments(outs[code].replace('>한국어</a>', '></a>'))))
                print(f'== {code}/{page}: 번역 안 된 조각 {len(left)}개')
                for t in left:
                    print('  ' + t)
            continue
        for code, s in outs.items():
            d = os.path.join(SITE, LANGS[code][1])
            os.makedirs(d, exist_ok=True)
            p = os.path.join(d, page)
            open(p, 'w', encoding='utf-8').write(s)
            written.append(p)
        built.append(page)
    if a.segments:
        return

    # data-live 값 채우기(언어별 표기). 실패하면 빌드도 실패한다.
    r = subprocess.run(['node', os.path.join(ROOT, 'tools', 'live', 'bake.mjs'), '--data', os.path.join(ROOT, 'data', 'live.json'), *written],
                       cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit('bake 실패:\n' + r.stdout + r.stderr)
    print(r.stdout.splitlines()[0])

    problems = []
    for p in written:
        if os.sep + 'en' + os.sep in p or os.sep + 'ja' + os.sep in p:
            left = no_hangul(open(p, encoding='utf-8').read())
            if left:
                problems.append(f'{os.path.relpath(p, ROOT)}: 한글이 남음 "{"".join(left)[:60]}"')
    if problems:
        raise SystemExit('\n'.join(problems) + '\n(python3 _src/build_i18n.py --segments 로 빠진 조각을 볼 수 있습니다)')

    # 쓰이지 않은 번역 항목(원본이 바뀌어 남은 것)
    for code, table in (('en', EN), ('ja', JA)):
        unused = [k for k in table if not used[code][k]]
        if unused and not skipped:
            print(f'경고: {code} 번역표에서 쓰이지 않은 항목 {len(unused)}개: ' + ' | '.join(u[:30] for u in unused[:8]))

    build_css()
    build_sitemap(PAGES, a.lastmod)
    print('만듦: ' + ', '.join(built) + ' × ko·en·ja, style.css, style-ja.css, sitemap.xml')
    if skipped:
        print('건너뜀(옛 신문형 원본, 시안 D 가져오기 전): ' + ', '.join(skipped))


if __name__ == '__main__':
    main()
