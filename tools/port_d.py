# -*- coding: utf-8 -*-
"""시안 D(_시안/D-poster)를 실제 사이트의 원본으로 가져온다. 다시 돌려도 같은 결과가 나온다.

사용: python3 tools/port_d.py [--src _시안/D-poster] [--dry-run]

하는 일
  - 쪽(index, hub, works, network, column 가운데 시안에 있는 것) → _src/ko/<쪽>.html
      · 바깥 절대 주소(https://mrhwang-dev.github.io/hwangchiwoong/...)를 상대 주소로 바꾼다
      · 각 쪽의 첫 사진을 뺀 <img>에 loading="lazy" decoding="async"를 단다(시안은 스크린샷 때문에 뺐다)
  - style.css → _src/style.css (손대지 않은 원본. 언어별 덧붙임은 _src/style-add.css, 합치는 일은 빌드)
  - img/, fonts/ → hwangchiwoong/img/, hwangchiwoong/fonts/ (덮어씀)
  - 404.html → 저장소 루트 404.html (시안에 있을 때만)
  - og/card-<언어>-<쪽>.png → hwangchiwoong/img/ (쪽마다 다른 공유 이미지. 빌드가 og:image로 건다. og/shoot.mjs가 찍는다)
  - icon/favicon.ico → 저장소 루트 favicon.ico (주소창에 /favicon.ico를 바로 찾는 곳용. icon/render.mjs가 찍는다)
  - 다섯 쪽이 모두 D로 바뀌었으면, 어디에서도 쓰지 않는 사진·글꼴을 hwangchiwoong/에서 지운다
옮기지 않는 것: README.md, check.mjs, shots/, manuscript_check.py, og/og.html·og/shoot.mjs, icon/의 SVG 원본과 스크립트 등 위 목록에 없는 모든 파일.
가져온 뒤에는 python3 _src/build_i18n.py 로 세 언어를 만든다.
"""
import argparse, os, re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
PAGES = ['index.html', 'hub.html', 'works.html', 'network.html', 'column.html']
SITE = os.path.join(ROOT, 'hwangchiwoong')
SRC_KO = os.path.join(ROOT, '_src', 'ko')
ABS = 'https://mrhwang-dev.github.io/hwangchiwoong/'
IMG_EXT = ('.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg', '.ico')
FONT_EXT = ('.woff2', '.woff', '.ttf', '.otf')
# 빌드가 만들거나 빌드가 head에 넣는 파일: 쪽 원본에 이름이 없어도 지우지 않는다
# (공유 이미지 card-*.png는 main()이 og/에 있는 것으로 더한다)
KEEP = {'fonts/PretendardJP-subset.woff2'}
CARD = re.compile(r'card-(ko|en|ja)-[a-z]+\.png$')


def relativize(s):
    """시안의 바깥 절대 주소를 한국어 쪽 기준 상대 주소로 바꾼다. 언어 전환 링크는 빌드가 다시 만든다."""
    def rep(m):
        rest = m.group(2)
        if rest in ('', '#'):
            rest = 'index.html' + rest
        elif rest.startswith('#'):
            rest = 'index.html' + rest
        elif rest.endswith('/'):
            rest += 'index.html'
        return m.group(1) + rest + '"'
    return re.sub(r'((?:href|src|srcset)=")' + re.escape(ABS) + r'([^"]*)"', rep, s)


def lazy_images(s):
    """첫 <img>는 그대로 두고 나머지에 loading="lazy" decoding="async"를 단다(이미 있으면 그대로)."""
    seen = [0]

    def rep(m):
        tag = m.group(0)
        seen[0] += 1
        if seen[0] == 1 or 'loading=' in tag:
            return tag
        return tag[:-1].rstrip('/').rstrip() + ' loading="lazy" decoding="async">'
    return re.sub(r'<img\b[^>]*>', rep, s)


def port_page(text):
    out = relativize(text)
    out = lazy_images(out)
    left = re.findall(re.escape(ABS) + r'[^"\s<]*', out)
    if left:
        raise SystemExit(f'절대 주소가 남았습니다: {left[:3]}')
    return out


def write_if_changed(path, data, dry, log):
    old = open(path, 'rb').read() if os.path.exists(path) else None
    if old == data:
        return False
    log.append(('바꿈' if old is not None else '새로') + ' ' + os.path.relpath(path, ROOT))
    if not dry:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'wb').write(data)
    return True


def copy_dir(src, dst, exts, dry, log):
    names = []
    if not os.path.isdir(src):
        return names
    for name in sorted(os.listdir(src)):
        p = os.path.join(src, name)
        if os.path.isfile(p) and name.lower().endswith(exts):
            write_if_changed(os.path.join(dst, name), open(p, 'rb').read(), dry, log)
            names.append(name)
    return names


def referenced(texts):
    """원본 쪽·CSS·404가 가리키는 img/·fonts/ 파일 이름."""
    refs = set()
    for t in texts:
        for m in re.finditer(r'(?:^|[("\'\s/,])((?:img|fonts)/[A-Za-z0-9._-]+)', t):
            refs.add(m.group(1))
    return refs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, '_시안', 'D-poster'))
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()
    src = os.path.abspath(a.src)
    log, ported, missing = [], [], []

    for page in PAGES:
        p = os.path.join(src, page)
        if not os.path.exists(p):
            missing.append(page)
            continue
        text = open(p, encoding='utf-8').read()
        write_if_changed(os.path.join(SRC_KO, page), port_page(text).encode('utf-8'), a.dry_run, log)
        ported.append(page)
    if 'index.html' not in ported:
        raise SystemExit(f'{src}에 index.html이 없습니다')

    write_if_changed(os.path.join(ROOT, '_src', 'style.css'), open(os.path.join(src, 'style.css'), 'rb').read(), a.dry_run, log)
    copy_dir(os.path.join(src, 'img'), os.path.join(SITE, 'img'), IMG_EXT, a.dry_run, log)
    copy_dir(os.path.join(src, 'fonts'), os.path.join(SITE, 'fonts'), FONT_EXT, a.dry_run, log)
    if os.path.exists(os.path.join(src, '404.html')):
        write_if_changed(os.path.join(ROOT, '404.html'), open(os.path.join(src, '404.html'), 'rb').read(), a.dry_run, log)
    og_dir = os.path.join(src, 'og')
    cards = sorted(n for n in os.listdir(og_dir) if CARD.match(n)) if os.path.isdir(og_dir) else []
    for name in cards:
        write_if_changed(os.path.join(SITE, 'img', name), open(os.path.join(og_dir, name), 'rb').read(), a.dry_run, log)
    ico = os.path.join(src, 'icon', 'favicon.ico')
    if os.path.exists(ico):
        write_if_changed(os.path.join(ROOT, 'favicon.ico'), open(ico, 'rb').read(), a.dry_run, log)

    # 다섯 쪽이 모두 D일 때만 정리한다(아직 옛 network·column이 옛 사진·글꼴을 쓰는 동안은 지우지 않는다)
    pruned = []
    old_style = [pg for pg in PAGES if '{{LANG}}' in open(os.path.join(SRC_KO, pg), encoding='utf-8').read()] if not a.dry_run else []
    if not missing and not old_style:
        texts = [open(os.path.join(SRC_KO, pg), encoding='utf-8').read() for pg in PAGES]
        for extra in (os.path.join(ROOT, '_src', 'style.css'), os.path.join(ROOT, '_src', 'style-add.css')):
            if os.path.exists(extra):
                texts.append(open(extra, encoding='utf-8').read())
        root404 = open(os.path.join(ROOT, '404.html'), encoding='utf-8').read().replace('/hwangchiwoong/', '')
        texts.append(root404)
        refs = referenced(texts) | KEEP | {f'img/{n}' for n in cards}
        for sub in ('img', 'fonts'):
            d = os.path.join(SITE, sub)
            for name in sorted(os.listdir(d)):
                rel = f'{sub}/{name}'
                if rel not in refs:
                    pruned.append(rel)
                    if not a.dry_run:
                        os.remove(os.path.join(d, name))

    print(f"가져옴: {', '.join(ported)}" + (f" / 시안에 아직 없음: {', '.join(missing)}" if missing else ''))
    if old_style:
        print(f"옛 신문형 원본이 남은 쪽(빌드가 건너뜀): {', '.join(old_style)}")
    for line in log:
        print('  ' + line)
    if not log:
        print('  바뀐 파일 없음')
    for rel in pruned:
        print('  지움 hwangchiwoong/' + rel)
    if a.dry_run:
        print('(--dry-run: 아무것도 쓰지 않음)')


if __name__ == '__main__':
    main()
