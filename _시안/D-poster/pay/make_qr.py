# -*- coding: utf-8 -*-
"""후원 블록의 토스 송금 QR(img/toss-qr.svg)을 만든다. PC 화면에서만 보인다(휴대폰은 버튼으로 바로 연다).

사용(저장소 루트): /tmp/portfolio-fontvenv/bin/python _시안/D-poster/pay/make_qr.py   (segno 필요: pip install segno)
- 담는 주소는 index.html 후원 블록의 토스 버튼 href와 같아야 한다(아래 TOSS). 계좌를 바꾸면 두 곳을 같이 고친다.
- 토스 송금 링크 supertoss://send?bank=…&accountNo=… 는 토스가 공개한 규격이 아니다. 앱 스킴(supertoss)만 공식 자료로
  확인되고, 경로와 파라미터·은행 표기('하나')는 다른 프로젝트들이 실기기로 확인한 형식을 따랐다.
- 카메라가 읽기 쉽게 밝은 바탕(--paper)에 어두운 점(--ink)으로 찍는다. 어두운 바탕에 밝은 점은 못 읽는 스캐너가 있다.
"""
import os
import segno

HERE = os.path.dirname(os.path.abspath(__file__))
TOSS = 'supertoss://send?bank=%ED%95%98%EB%82%98&accountNo=29891101216207&origin=linkgen'

qr = segno.make(TOSS, error='m', micro=False)
out = os.path.join(HERE, '..', 'img', 'toss-qr.svg')
qr.save(out, kind='svg', scale=1, border=4, dark='#0E0E0E', light='#F1EFEA', xmldecl=False, svgns=True, nl=True,
        svgclass=None, lineclass=None)
# 어떤 크기로 걸어도 선명하게 늘어나도록 viewBox를 단다(segno는 width·height만 쓴다)
n = qr.symbol_size(scale=1, border=4)[0]
svg = open(out, encoding='utf-8').read().replace(f'width="{n}" height="{n}"', f'viewBox="0 0 {n} {n}" shape-rendering="crispEdges"', 1)
assert 'viewBox' in svg
open(out, 'w', encoding='utf-8').write(svg)
print('만듦:', os.path.relpath(out), f'버전 {qr.version}, 오류 정정 {qr.error}, {n}칸')
