# -*- coding: utf-8 -*-
"""파비콘 원본(SVG) 두 장을 만든다: 검은 바탕에 오렌지 '황'.

사용(저장소 루트): /tmp/portfolio-fontvenv/bin/python _시안/D-poster/icon/make_svg.py
  - 글자는 사이트 글꼴(fonts/PretendardVariable.woff2)을 공유 이미지 이름과 같은 굵기(880)로 고정해 윤곽선으로 옮긴다.
    그래서 SVG는 글꼴 없이도 같은 모양으로 보인다.
  - icon/icon.svg       파비콘(모서리를 조금 둥글린 정사각형). 사이트 img/icon.svg로 들어간다.
  - icon/icon-full.svg  홈 화면 아이콘용(꽉 찬 정사각형. iOS가 모서리를 스스로 둥글린다)
  PNG와 favicon.ico는 icon/render.mjs가 이 SVG에서 찍는다.
"""
import os
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, '..', 'fonts', 'PretendardVariable.woff2')
CHAR = '황'
WEIGHT = 880
INK, SIGNAL = '#0E0E0E', '#FF5A1F'   # style.css의 --ink, --signal
SIZE = 64                            # viewBox 한 변
BOX = 54                             # 글자가 들어갈 칸(한 변). 나머지는 여백(16px에서도 덩어리가 보이게 크게)


def glyph_path():
    font = instancer.instantiateVariableFont(TTFont(FONT), {'wght': WEIGHT})
    gname = font.getBestCmap()[ord(CHAR)]
    gs = font.getGlyphSet()
    bp = BoundsPen(gs)
    gs[gname].draw(bp)
    x0, y0, x1, y1 = bp.bounds
    w, h = x1 - x0, y1 - y0
    k = BOX / max(w, h)
    # 글꼴 좌표(위가 +)를 SVG 좌표(아래가 +)로: 뒤집고, 칸 가운데에 놓는다
    dx = (SIZE - w * k) / 2 - x0 * k
    dy = (SIZE - h * k) / 2 + y1 * k
    sp = SVGPathPen(gs, ntos=lambda v: ('%.2f' % v).rstrip('0').rstrip('.'))
    gs[gname].draw(TransformPen(sp, (k, 0, 0, -k, dx, dy)))
    return sp.getCommands()


def svg(path, radius):
    rect = f'<rect width="{SIZE}" height="{SIZE}"' + (f' rx="{radius}"' if radius else '') + f' fill="{INK}"/>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}">'
            f'{rect}<path fill="{SIGNAL}" d="{path}"/></svg>\n')


if __name__ == '__main__':
    d = glyph_path()
    for name, radius in (('icon.svg', 10), ('icon-full.svg', 0)):
        p = os.path.join(HERE, name)
        open(p, 'w', encoding='utf-8').write(svg(d, radius))
        print('만듦:', os.path.relpath(p), os.path.getsize(p), 'bytes')
