# LIVE-CONTRACT — 자동 갱신 키 규칙

포트폴리오의 수치·날짜·갈무리 사진은 자동 갱신 장치(`tools/live/`)가 맞춥니다. 디자인 워커는 시안 HTML에서 **바뀌는 값이 들어갈 자리에 `data-live`를 답니다.** 배포할 때 장치가 `data/live.json`의 값으로 그 자리의 글자를 바꿉니다. JS가 없어도 HTML에 최신 값이 들어갑니다.

- 값의 출처, 읽는 주기, 배포 절차: `tools/live/README.md`
- 키 목록의 원본: `tools/live/lib.mjs`의 `KEYS`. 아래 표와 다르면 시험(`node --test tools/live/test.mjs`)이 실패합니다.

## 쓰는 법

```html
<!-- 글자 바꾸기: 요소 안에는 글자만 둡니다. 지금 값을 그대로 적어 두면 미리보기에서도 자연스럽습니다. -->
흩어진 학보 기사 <span data-live="hub.articles_man">88만</span> 건

<!-- 날짜는 <time>에 달면 datetime 속성도 함께 맞춥니다. -->
<time data-live="hub.read_at">2026년 12월 16일</time> 기준

<!-- 기본 표기 대신 다른 표기를 쓰려면 data-live-format -->
<time data-live="shots.hub_home.captured_at" data-live-format="date-dot">2026.12.16</time>

<!-- 자식 태그를 둘 수 없는 곳(<title>, <option>)은 틀로 씁니다. {키} 또는 {키|표기} -->
<title data-live-tpl="흩어진 학보 기사 {hub.articles_man} 건, 한곳에서 찾다 — 황치웅">흩어진 학보 기사 88만 건, 한곳에서 찾다 — 황치웅</title>

<!-- 속성 값은 data-live-attr-속성이름 틀로 씁니다(<meta content>, <img alt> 등). -->
<meta name="description" content="전국 233개 대학, 477개 언론의 …" data-live-attr-content="전국 {hub.universities}개 대학, {hub.outlets}개 언론의 …">
```

- 언어는 문서의 `<html lang>`(ko·en·ja)으로 정합니다. 한 요소만 다르게 하려면 `data-live-lang="ko"`.
- 영어·일본어 페이지에서도 **같은 키**를 씁니다. 표기만 언어에 맞게 바뀝니다(아래 '표기').
- 숫자 뒤의 단위('건', '곳', '개')와 문장은 HTML에 그대로 둡니다. 키는 숫자·날짜만 바꿉니다.
- 지금 영어·일본어 페이지는 `_src/build_i18n.py`가 한국어 문자열을 통째로 찾아 바꿔 만듭니다. 문장 안에 `data-live` 요소를 넣으면 문장이 조각으로 나뉘므로 번역표(`_src/i18n.py`)도 조각 단위로 맞춰야 합니다. `data-live` 요소 안의 글자는 배포 때 언어에 맞게 바뀌므로 번역하지 않아도 되지만, 한글('88만')이 남아 있으면 번역 빌드의 한글 검사에 걸릴 수 있습니다.

## 지킬 것

1. **`data-live` 요소 안에는 글자만** 둡니다. `<span data-live="…"><b>…</b></span>`처럼 안에 태그가 있으면 배포가 실패합니다. 꾸밈은 바깥 요소에 겁니다.
2. **모르는 키, 값이 없는 키, 잘못된 표기를 쓰면 배포가 실패합니다**(사이트는 직전 배포 그대로 남습니다). 시안을 고친 뒤 `node tools/live/bake.mjs --data data/live.json --check <시안 폴더>`로 미리 확인할 수 있습니다.
3. **과거 기록의 수치에는 달지 않습니다.** 그때의 사실이라 시점이 고정된 값입니다(아래 '키를 만들지 않는 값').
4. 값이 바뀌면 문장이 틀어질 수 있는 곳은 문장을 값과 무관하게 쓰거나 고정 키를 씁니다. 예: "4분기 정정 요청 3건은 **모두** 하루 안에 처리했다"는 처리 수가 요청 수보다 적어지면 틀립니다. 분기가 바뀌면 `hub.q.*`는 새 분기(처음엔 0건)를 가리키므로, 4분기 이야기를 하는 문장에는 `hub.q_2026_4.*`를 씁니다.
5. 어림수 `hub.articles_man`은 **내림**입니다(881,402 → 88만). '88만 건'은 '적어도 88만 건'이라는 뜻입니다.
6. 국문 기사 수는 `hub.articles_ko`이고 표기는 **'국문 730,771건'**입니다(예전 원고의 '국문 최신'에서 '최신'은 뺍니다. 황치웅 결정 2026-12-16). 바닥글의 '기사 881,402건'(`hub.articles`)과는 다른 값입니다.

## 갈무리 사진과 캡션

황치웅 결정(2026-12-16): 화면 갈무리의 캡션은 '갈무리 = 황치웅' 대신 **'자동 갈무리'**로 쓰고, 날짜는 키로 채웁니다.

| 사진 | 크기 | 날짜 키 |
|---|---|---|
| `img/hub-home.jpg` | 1115×690 | `shots.hub_home.captured_at` |
| `img/hub-home-m.jpg` (좁은 화면용) | 568×602 | `shots.hub_home_m.captured_at` |
| `img/hub-issues.jpg` | 1176×960 | `shots.hub_issues.captured_at` |
| `img/hub-issues-m.jpg` (좁은 화면용) | 548×354 | `shots.hub_issues_m.captured_at` |
| `img/net-home.jpg` | 1115×610 | `shots.net_home.captured_at` |

다섯 장을 한 번에 찍으므로 캡션 하나로 모을 때는 `shots.captured_at`(가장 이른 촬영 시각)을 씁니다.

```html
<figcaption>campuspress.kr 홈 화면, <time data-live="shots.hub_home.captured_at">2026년 12월 16일</time>. 자동 갈무리</figcaption>
```

- 파일 이름과 크기는 바꾸지 않습니다. 장치가 같은 이름·같은 크기로 덮어씁니다.
- 사진의 구도(어디를 자르는지)는 `tools/live/README.md` '갈무리 구도'에 있습니다. 허브 첫 화면이 11월과 달라져 사진 속 내용도 달라졌습니다(어워드 띠, 에디터픽). 사진 설명(alt)과 캡션 내용을 새 화면에 맞게 고쳐야 합니다.
- 단체가 찍은 현장 사진(`conference-2026.jpg`, '사진 = 대학언론인 네트워크')은 자동 갱신 대상이 아닙니다.

## 원고 문장별 예시

| 원고(11월 20일 값) | data-live를 단 모양 |
|---|---|
| 흩어진 학보 기사 85만 건, | `흩어진 학보 기사 <span data-live="hub.articles_man">88만</span> 건,` |
| 전국 195개 대학, 432개 언론의 기사를 | `전국 <span data-live="hub.universities">233</span>개 대학, <span data-live="hub.outlets">477</span>개 언론의 기사를` |
| 숫자판 853,627 / 195 / 432 | `<span class="fig" data-live="hub.articles">881,402</span>모은 기사`, 대학은 `hub.universities`, 언론은 `hub.outlets` |
| 모은 기사 (국문 최신 750,813건) | `모은 기사 (국문 <span data-live="hub.articles_ko">730,771</span>건)` |
| 출처: campuspress.kr 메인 표기, 2026년 11월 20일 기준 | `출처: campuspress.kr 메인 표기, <time data-live="hub.read_at">2026년 12월 16일</time> 기준` |
| 최종 갱신 2026년 11월 20일 | `최종 갱신 <time data-live="site.updated_at">2026년 12월 16일</time>` |
| 신문 머리 날짜 2026년 11월 20일 금요일 | `<time data-live="site.updated_at" data-live-format="date-weekday">2026년 12월 16일 수요일</time>` |
| 4분기 정정 요청 3건 | `4분기 정정 요청 <span data-live="hub.q_2026_4.corrections">3</span>건` |
| (새 사실) 수집을 멈춘 언론 14곳 | `<span data-live="hub.stopped_outlets">14</span>곳` |
| (새 사실) 최근 30일 기사 6,098건 | `<span data-live="hub.recent30_articles">6,098</span>건` |
| (새 사실) 대언넷 활동 기록 313건 | `<span data-live="net.activities">313</span>건` |

- '최종 갱신'에 `site.updated_at`을 달면 그 줄은 '수치를 마지막으로 맞춘 날'이 됩니다. 글을 고친 날을 뜻하려면 달지 않고 손으로 적습니다.
- '(새 사실)'은 원고에 없는 값입니다. 넣을지는 황치웅이 정합니다.

## 표기

| 표기 | ko | en | ja |
|---|---|---|---|
| `number` | 881,402 | 881,402 | 881,402 |
| `man` | 88만 | 880,000 | 88万 |
| `date` | 2026년 12월 16일 | December 16, 2026 | 2026年12月16日 |
| `date-dot` | 2026.12.16 | 2026.12.16 | 2026.12.16 |
| `date-weekday` | 2026년 12월 16일 수요일 | Wednesday, December 16, 2026 | 2026年12月16日（水） |
| `month` | 2026년 12월 | December 2026 | 2026年12月 |
| `month-dot` | 2026.12 | 2026.12 | 2026.12 |
| `datetime` | 2026년 12월 16일 12:41 | December 16, 2026, 12:41 KST | 2026年12月16日 12:41 |
| `datetime-dot` | 2026.12.16 12:41 | 2026.12.16 12:41 | 2026.12.16 12:41 |
| `time` | 12:41 | 12:41 | 12:41 |
| `quarter` | 2026년 4분기 | Q4 2026 | 2026年第4四半期 |
| `avg` | 하루 안 / 3일 | within a day / 3 days | 1日以内 / 3日 |

시각은 모두 한국 시간입니다. `<time>`의 datetime은 표기의 정밀도를 따릅니다(날짜 표기면 `2026-12-16`, 시각 표기면 `2026-12-16T12:41+09:00`).

## 키 목록

`hub.q.<칸>`은 투명성 보고서의 가장 최근 분기(지금은 2026년 4분기, 진행 중), `hub.q_YYYY_Q.<칸>`은 그 분기로 고정입니다(예: `hub.q_2026_4.corrections`).

<!-- keys:start -->
| 키 | 기본 표기 | 쓸 수 있는 표기 | 뜻 |
|---|---|---|---|
| `hub.articles` | number | number, man | 허브가 모은 기사 수(바닥글 "기사 N건") |
| `hub.articles_man` | man | man, number | 같은 값의 만 단위 어림수(내림). ko "88만", ja "88万", en "880,000" |
| `hub.articles_ko` | number | number, man | 국문 기사 수(/articles 화면 "국문 N건"). 바닥글 기사 수와 다른 값 |
| `hub.universities` | number | number | 기사가 있는 대학 수(바닥글 "대학 N곳") |
| `hub.outlets` | number | number | 기사가 있는 언론 수(바닥글 "언론 N곳") |
| `hub.read_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | 위 숫자들을 읽은 시각. "…기준" 날짜에 쓴다 |
| `hub.collected_at` | datetime | datetime, date, date-dot, date-weekday, month, month-dot, datetime-dot, time | 허브의 마지막 수집 시각(바닥글 "마지막 수집") |
| `hub.stopped_outlets` | number | number | 수집을 멈춘 언론 수(투명성 보고서) |
| `hub.recent30_articles` | number | number | 최근 30일 기사 수(투명성 보고서) |
| `hub.recent30_universities` | number | number | 최근 30일 기사를 낸 대학 수 |
| `hub.recent30_outlets` | number | number | 최근 30일 기사를 낸 언론 수 |
| `hub.recent30_from` | date | date, date-dot, date-weekday, month, month-dot | 최근 30일 집계 시작일 |
| `hub.recent30_to` | date | date, date-dot, date-weekday, month, month-dot | 최근 30일 집계 끝날 |
| `net.activities` | number | number | 대언넷 홈페이지 활동 기록 수(홈 "전체 N건 보기") |
| `net.read_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | 대언넷 값을 읽은 시각 |
| `shots.captured_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | 갈무리 다섯 장 가운데 가장 이른 촬영 시각(한 번에 찍으므로 보통 같다) |
| `shots.hub_home.captured_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | hub-home.jpg 촬영 시각 |
| `shots.hub_home_m.captured_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | hub-home-m.jpg 촬영 시각 |
| `shots.hub_issues.captured_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | hub-issues.jpg 촬영 시각 |
| `shots.hub_issues_m.captured_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | hub-issues-m.jpg 촬영 시각 |
| `shots.net_home.captured_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | net-home.jpg 촬영 시각 |
| `site.updated_at` | date | date, date-dot, date-weekday, month, month-dot, datetime, datetime-dot, time | 수치를 마지막으로 읽은 시각(live.json을 만든 시각). 비상용 --reuse로 배포하면 그때 읽은 시각이 그대로 남는다 |
| `hub.q.label` · `hub.q_YYYY_Q.label` | quarter | quarter | 분기 이름. ko "2026년 4분기", en "Q4 2026", ja "2026年第4四半期" |
| `hub.q.corrections` · `hub.q_YYYY_Q.corrections` | number | number | 기사 정보 정정 요청 건수 |
| `hub.q.byline` · `hub.q_YYYY_Q.byline` | number | number | 작성자 표기 정정·이름 가리기 요청 건수 |
| `hub.q.exclusions` · `hub.q_YYYY_Q.exclusions` | number | number | 수집·공개 제외 요청 건수 |
| `hub.q.processed` · `hub.q_YYYY_Q.processed` | number | number | 처리한 요청 건수 |
| `hub.q.avg` · `hub.q_YYYY_Q.avg` | avg | avg | 평균 처리 일수. ko "하루 안"/"N일"/"처리한 요청 없음" |
| `hub.q.from` · `hub.q_YYYY_Q.from` | date | date, date-dot, date-weekday, month, month-dot | 집계 시작일 |
| `hub.q.to` · `hub.q_YYYY_Q.to` | date | date, date-dot, date-weekday, month, month-dot | 집계 끝날(진행 중이면 읽은 날) |
<!-- keys:end -->

## 키를 만들지 않는 값

그때의 기록이라 시점이 고정된 값입니다(`_시안/_자료/최신화.md` '바꾸지 않는 값'). `data-live`를 달지 않습니다.

- "기사가 75만 건을 넘으면서 생긴 비용"(10월 요금), "5,000만 행", "8,200만 행", "33달러", "이틀 새 248번", "2,000분"
- 구글 색인 186 → 9,120(11월 20일), 클릭 359회·노출 12,000회(10월 5일~11월 18일), 제외 704개, 사이트맵 1,184개 중 125개 — 서치 콘솔 자료라 자동으로 읽을 방법이 없습니다. 날짜를 밝힌 채 둡니다.
- 대언넷 11월 19일 정식 전환, 2015년 1,700여 부, 경력 연도 등 지난 사건
