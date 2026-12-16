#!/usr/bin/env python3
"""원고.md의 <!-- id --> 블록이 시안 페이지에 빠짐없이 들어갔는지 대조한다.
사용(저장소 루트): python3 _시안/D-poster/manuscript_check.py 원고.md _시안/D-poster
- main.*, site.colophon -> index.html / hub.* -> hub.html / work.* -> works.html
- net.* -> network.html / col.* -> column.html (main.col.summary는 index)
- 블록을 줄·' / '·' · '·' — '·' → '·문장 끝으로 쪼개고, 띄어쓰기와 문장부호를 지운 뒤 페이지 글자에서 찾는다.
- 통째로 없으면 낱말 단위로 다시 보고 '순서만 바뀜'과 '빠짐'을 가른다.
- 원고에 적힌 https 주소는 페이지의 href에 있는지 본다.
"""
import html
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ms_path, folder = Path(sys.argv[1]), Path(sys.argv[2])


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts, self.hrefs, self.skip = [], set(), 0

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style'):
            self.skip += 1
        for k, v in attrs:
            if k == 'href' and v:
                self.hrefs.add(v)

    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.skip -= 1

    def handle_data(self, d):
        if not self.skip:
            self.parts.append(d)


def page(name):
    t = Text()
    t.feed((folder / name).read_text())
    return ' '.join(t.parts), t.hrefs


PAGES = {n: page(n) for n in ('index.html', 'hub.html', 'works.html', 'network.html', 'column.html')}
PUNCT = re.compile(r"[\s·•—–\-/:,.'\"‘’“”()\[\]~*→>]+")


def norm(s):
    return PUNCT.sub('', html.unescape(s))


NORM = {n: norm(t) for n, (t, _) in PAGES.items()}

src = ms_path.read_text()
src = src.split('## agy 메모')[0]
blocks = []
for m in re.finditer(r'<!-- id: ([^\s>]+)[^>]*-->\n(.*?)(?=\n<!-- id:|\n#{1,3} |\n#### \d+\. |\n---|\Z)', src, re.S):
    blocks.append((m.group(1), m.group(2).strip()))


def target(i):
    if i.startswith('main.') or i == 'site.colophon':
        return 'index.html'
    if i.startswith('hub.'):
        return 'hub.html'
    if i.startswith('work.'):
        return 'works.html'
    if i.startswith('net.'):
        return 'network.html'
    if i.startswith('col.'):
        return 'column.html'
    return None


# 일부러 뺀 라벨(README '바꾼 라벨' 표에 이유가 있음)
INTENTIONAL = {('main.edition', '제1호'): "신문 용어 '제1호'는 1차 브리프대로 뺌", ('main.hub.kicker', '톱'): "신문 용어 '톱'은 1차 브리프대로 '작업물 1'로 바꿈"}

total = ok_blocks = 0
missing, reordered, url_missing, intentional, excluded = [], [], [], [], []
for bid, body in blocks:
    t = target(bid)
    if t is None:
        excluded.append(bid)
        continue
    total += 1
    text = re.sub(r'<!-- live:[^>]*-->', '', body)
    urls = re.findall(r'https?://[^\s)]+', text)
    text = re.sub(r'https?://[^\s)]+', '', text)
    text = re.sub(r'^\s*[-*]\s+', '', text, flags=re.M)
    text = re.sub(r'^#{4,}\s+', '', text, flags=re.M)
    frags = re.split(r'\n| / | · | — | → |(?<=[.다])\s+', text)
    bad = False
    for f in frags:
        n = norm(f)
        if len(n) < 2 and not (bid, f.strip()) in INTENTIONAL:
            continue
        if (bid, f.strip()) in INTENTIONAL:
            intentional.append((bid, f.strip(), INTENTIONAL[(bid, f.strip())]))
            continue
        if n in NORM[t]:
            continue
        words = [norm(w) for w in f.split() if norm(w)]
        if words and all(w in NORM[t] for w in words):
            reordered.append((bid, f.strip()))
        else:
            missing.append((bid, f.strip()))
            bad = True
    hrefs = PAGES[t][1]
    for u in urls:
        if u not in hrefs and u.rstrip('/') not in {h.rstrip('/') for h in hrefs}:
            url_missing.append((bid, u))
            bad = True
    if not bad:
        ok_blocks += 1

print(f'대조 대상 id {total}개 (대상 쪽이 없어 제외한 id {len(excluded)}개)')
print(f'모든 조각이 들어간 id {ok_blocks}개')
print(f'빠진 조각 {len(missing)}건, 빠진 링크 {len(url_missing)}건')
for b, f in missing:
    print('  빠짐:', b, '|', f)
for b, u in url_missing:
    print('  링크 없음:', b, '|', u)
print(f'순서만 바뀐 조각 {len(reordered)}건(낱말은 모두 있음, 눈으로 확인)')
for b, f in reordered:
    print('  순서:', b, '|', f)
print(f'일부러 뺀 라벨 {len(intentional)}건')
for b, f, why in intentional:
    print('  뺌:', b, '|', f, '|', why)
print('제외한 id:', ', '.join(excluded) if excluded else '없음')

# 예전 값이 남았는지
OLD = ['186 → 9,120', '186<span class="arrow"> → </span>9,120', '853,627', '85만', '갈무리 = 황치웅', '750,813', '국문 최신', '195개', '432개', '편집 판단 4가지']
left = []
for n in PAGES:
    raw = (folder / n).read_text()
    for o in OLD:
        if o in raw:
            left.append((n, o))
print('남은 예전 값:', left if left else '없음')
