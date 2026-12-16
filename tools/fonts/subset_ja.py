# -*- coding: utf-8 -*-
"""일본어 쪽 글꼴 hwangchiwoong/fonts/PretendardJP-subset.woff2 를 다시 만든다.

일본어 쪽(hwangchiwoong/ja/*.html)에 실제로 나오는 글자, bake가 일본어로 채우는 날짜·숫자 표기의 글자
(tools/live/lib.mjs), 기본 글자(ASCII, 일본어 문장부호, 히라가나·가타카나, 전각 영숫자)만 남긴다.
굵기 축(wght)은 원본 그대로 둔다(Pretendard JP는 45~930).

원본: Pretendard JP 1.3.9 (SIL Open Font License 1.1, https://github.com/orioncactus/pretendard)
     public/variable/PretendardJPVariable.ttf

준비(한 번):
  python3 -m venv /tmp/portfolio-fontvenv
  /tmp/portfolio-fontvenv/bin/pip install 'fonttools[woff]'      # brotli 포함
사용:
  /tmp/portfolio-fontvenv/bin/python tools/fonts/subset_ja.py            # 만들기
  /tmp/portfolio-fontvenv/bin/python tools/fonts/subset_ja.py --check    # 지금 글꼴에 빠진 글자만 보기(쓰지 않음)
원본 zip이 --zip 자리에 없으면 GitHub 릴리스에서 내려받는다.

일본어 원고나 번역표(_src/i18n.py)를 고쳐 새 한자가 생기면 빌드 뒤 --check 로 확인하고, 빠진 글자가 있으면 다시 만든다.
"""
import argparse, glob, html, io, os, re, sys, urllib.request, zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'hwangchiwoong', 'fonts', 'PretendardJP-subset.woff2')
ZIP_URL = 'https://github.com/orioncactus/pretendard/releases/download/v1.3.9/PretendardJP-1.3.9.zip'
ZIP_DEFAULT = '/tmp/portfolio-fonts-src/PretendardJP-1.3.9.zip'
TTF_IN_ZIP = 'public/variable/PretendardJPVariable.ttf'
# 숫자 서식(font-variant-numeric: tabular-nums)과 일본어 자간 조정에 쓰는 기능을 기본 목록에 더한다
EXTRA_FEATURES = ['tnum', 'pnum', 'lnum', 'palt', 'halt']

BASE_RANGES = [
    (0x0020, 0x007E),   # ASCII
    (0x00A0, 0x00FF),   # 라틴-1 문장부호·기호(×, ·, « » 등)
    (0x2010, 0x2027),   # 대시, 따옴표, 말줄임표
    (0x2030, 0x203B),   # ‰ ′ ″ ※
    (0x2190, 0x2193),   # 화살표
    (0x3000, 0x303F),   # 일본어 문장부호(、。「」『』【】〜 등)
    (0x3041, 0x309F),   # 히라가나
    (0x30A0, 0x30FF),   # 가타카나
    (0xFF01, 0xFF5E),   # 전각 영숫자·기호
    (0xFF5F, 0xFF65),   # 반각 괄호·문장부호
]
CJK = re.compile(r'[　-ヿ㐀-䶿一-鿿＀-￯]')


def wanted_chars():
    """(기본 글자, 쪽과 bake 표기에 실제로 나오는 글자, 쪽 목록). 기본 범위에서 원본에 없는 글자는 조용히 건너뛴다."""
    base = set()
    for a, b in BASE_RANGES:
        base.update(chr(c) for c in range(a, b + 1))
    chars = set()
    pages = sorted(glob.glob(os.path.join(ROOT, 'hwangchiwoong', 'ja', '*.html')))
    if not pages:
        raise SystemExit('hwangchiwoong/ja/*.html이 없습니다. 먼저 python3 _src/build_i18n.py 를 돌리세요.')
    for p in pages:
        chars.update(html.unescape(open(p, encoding='utf-8').read()))
    # bake가 일본어로 채우는 표기(年月日, 曜日, 第·四半期, 万, 以内 등). 한글 주석은 빼고 일본어 글자만
    lib = open(os.path.join(ROOT, 'tools', 'live', 'lib.mjs'), encoding='utf-8').read()
    chars.update(CJK.findall(lib))
    return base, {c for c in chars if c >= ' ' and c != '\u007f'}, pages


def load_ttf(zip_path):
    if not os.path.exists(zip_path):
        os.makedirs(os.path.dirname(zip_path), exist_ok=True)
        print(f'내려받는 중: {ZIP_URL}')
        urllib.request.urlretrieve(ZIP_URL, zip_path)
    with zipfile.ZipFile(zip_path) as z:
        return io.BytesIO(z.read(TTF_IN_ZIP))


def missing_in(font_path, chars):
    from fontTools.ttLib import TTFont
    cmap = TTFont(font_path).getBestCmap()
    return sorted(c for c in chars if ord(c) not in cmap and not c.isspace())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--zip', default=ZIP_DEFAULT)
    ap.add_argument('--check', action='store_true', help='지금 글꼴에 빠진 글자만 보이고 끝낸다')
    a = ap.parse_args()
    base, chars, pages = wanted_chars()

    if a.check:
        miss = missing_in(OUT, chars)
        print(f'일본어 쪽 {len(pages)}개, 쓰인 글자 {len(chars)}개, 지금 글꼴에 없는 글자 {len(miss)}개')
        if miss:
            print('  ' + ''.join(miss))
        return 1 if miss else 0

    from fontTools import subset
    from fontTools.ttLib import TTFont
    font = TTFont(load_ttf(a.zip))
    cmap = font.getBestCmap()
    absent = sorted(c for c in chars if ord(c) not in cmap and not c.isspace())
    axes = {ax.axisTag: (ax.minValue, ax.maxValue) for ax in font['fvar'].axes}

    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = list(opts.layout_features) + EXTRA_FEATURES
    opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]   # 저작권·라이선스 이름표는 남긴다(OFL)
    opts.hinting = False
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(unicodes={ord(c) for c in chars | base if ord(c) in cmap})
    sub.subset(font)
    font.flavor = 'woff2'
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    before = os.path.getsize(OUT) if os.path.exists(OUT) else 0
    font.save(OUT)
    after = os.path.getsize(OUT)

    print(f'만듦: {os.path.relpath(OUT, ROOT)}  {before:,} → {after:,} 바이트')
    print(f'  쪽에 쓰인 글자 {len(chars)}개 + 기본 글자, 축 {axes}')
    if absent:
        print(f'  원본 글꼴에도 없는 글자 {len(absent)}개(브라우저가 다른 글꼴로 그림): {"".join(absent)}')
    still = missing_in(OUT, chars)
    if [c for c in still if c not in absent]:
        raise SystemExit(f'서브셋에서 빠진 글자가 있습니다: {"".join(still)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
