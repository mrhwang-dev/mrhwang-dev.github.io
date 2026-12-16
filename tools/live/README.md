# tools/live — 포트폴리오 자동 갱신 장치

> **2026-12-17부터 자동 갱신은 꺼져 있습니다(황치웅 결정).** GitHub Actions 워크플로(`.github/workflows/live-update.yml`)를 지웠고, Pages는 다시 main 가지를 그대로 배포합니다. 사이트에는 저장소에 커밋된 수치와 사진이 보입니다. 값을 새로 맞추려면 아래 '실행 방법(이 서버)'의 fetch → capture → bake를 이 서버에서 돌린 뒤 커밋합니다. 아래 구조 설명은 워크플로를 쓰던 때 기준입니다.

포트폴리오의 수치·날짜·갈무리 사진을 라이브 서비스(대학언론 허브 campuspress.kr, 대학언론인 네트워크 univjournalist.network) 기준으로 맞춥니다. 저장소에 커밋하지 않고, GitHub Actions가 사이트를 묶을 때 값을 채워 Pages에 배포합니다.

## 구조

```
매시 17분·47분(UTC) · main 푸시 · 수동 실행
  guard   Pages Source가 'GitHub Actions'인지 확인(아니면 경고만 남기고 끝)
  build   시험 → 사이트 묶기(_site) → plan → fetch → (하루 한 번) capture → bake → 바뀐 것이 있는지
  deploy  바뀐 것이 있을 때만 actions/deploy-pages로 배포
```

| 파일 | 하는 일 |
|---|---|
| `fetch.mjs` | 공개 페이지 3쪽을 읽어 `data/live.json`을 만든다. 값마다 출처 주소·읽은 시각(한국 시간)을 남긴다 |
| `parse.mjs` | 페이지에서 값을 읽는 함수. 못 찾으면 오류 |
| `capture.mjs` | 화면 갈무리 5장. 찍은 시각을 `live.json`의 `shots`에 남긴다 |
| `bake.mjs` | HTML의 `data-live` 자리를 `live.json` 값으로 채운다 |
| `plan.mjs` | (CI) 배포된 사이트에서 이전 `live.json`과 사진을 가져오고, 오늘 갈무리를 찍을지 정한다 |
| `sitehash.mjs` | (CI) 보이는 파일이 지난 배포와 같으면 배포를 건너뛴다 |
| `lib.mjs` | 한국 시간, 키 목록(계약), 표기 규칙 |
| `test.mjs`, `fixtures/` | 네트워크 없이 도는 시험(`node --test tools/live/test.mjs`). 12월 16일 실제 페이지에서 값이 있는 부분만 잘라 둔 자료 |
| `../../.github/workflows/live-update.yml` | 위 흐름 |

키 목록과 HTML에 다는 법: [`_시안/_자료/LIVE-CONTRACT.md`](../../_시안/_자료/LIVE-CONTRACT.md)

## 데이터 원천과 이유

CampusPressHub 소스(origin/main, 12월 16일)를 읽어 공개 통계 JSON이 있는지 찾았습니다. 쓸 만한 것은 없었습니다.

- `/api/status`, `/api/submissions/transparency`(투명성 집계 JSON)는 관리자 전용입니다.
- `/api/feed?count=1`은 국문 기사 수를 주지만, `robots.txt`가 모든 로봇에 `/api/`를 막고 있고, CORS 헤더가 없으며, 부를 때마다 DB에서 다시 셉니다.
- 소스 어디에도 `Access-Control-Allow-Origin`이 없습니다.

그래서 robots.txt가 허용하는 **공개 HTML 세 쪽**을 한 번 실행에 한 번씩 읽습니다(요청 3번, 사이 1초).

| 페이지 | 읽는 값 |
|---|---|
| `https://campuspress.kr/articles` | 바닥글 "기사 N건 · 대학 N곳 · 언론 N곳 · 마지막 수집"(모든 화면 공통), 목록 머리 "국문 N건" |
| `https://campuspress.kr/transparency` | 기준일, 수집을 멈춘 언론, 분기별 요청 처리, 최근 30일·전체 기간 분포, 바닥글(맞춰 보기용) |
| `https://univjournalist.network/` | "최신 활동 · 전체 N건 보기"(아래 "홈페이지에 남긴 활동 기록"과 맞춰 봄) |

실패로 끝내는 경우(옛 값이 새 값인 척 배포되지 않게):

- 값을 찾지 못하거나 숫자 모양이 아닐 때
- 허브가 DB 대신 저장본으로 답할 때(바닥글이 "미리 받아 둔 목록", 투명성 보고서가 "… 집계")
- 이전 배포 값의 절반 이하이거나 세 배 초과일 때(모은 기사·국문·대학·언론·대언넷 활동)
- 있을 수 있는 범위를 벗어날 때(예: 기사 10만~2천만 건, 국문 ≤ 전체)
- 바닥글과 투명성 보고서의 전체 기사·대학·언론 수가 5% 넘게 다를 때

허브의 마지막 수집이 48시간 넘게 지난 것은 알림만 남깁니다(그 시각도 허브가 보여 주는 사실이라 그대로 씁니다).

## 실행 방법(이 서버)

```sh
# 수치 읽기 → data/live.json
node tools/live/fetch.mjs

# 갈무리(먼저 free -m의 available이 3GB 이상인지 확인. 스크립트도 3GB 미만이면 멈춥니다)
PLAYWRIGHT_CORE_PATH=/home/dev/.scratch/node_modules/playwright-core \
PLAYWRIGHT_CHROMIUM_PATH=/home/dev/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell \
node tools/live/capture.mjs --out-dir _시안/_자료/live-test/img --live _시안/_자료/live-test/live.json --preview-dir _시안/_자료/live-test/preview

# 채우기: 검사만(--check) / 실제로 고치기
node tools/live/bake.mjs --data data/live.json --check <폴더나 HTML>
node tools/live/bake.mjs --data data/live.json <폴더나 HTML>

# 시험
node --test tools/live/test.mjs
```

CI에서는 `npm ci`로 `playwright-core`(1.65.0 고정)를 받고 `npx playwright-core install --with-deps --only-shell chromium`으로 브라우저를, `fonts-noto-cjk`·`fonts-noto-color-emoji`로 한글 글꼴을 설치합니다. 갈무리하는 날에만 설치합니다.

## 갈무리 구도

지금 사진(11월 20일)과 새 화면(12월 16일)을 견주어 정했습니다. 모두 배율 1(CSS 1px = 사진 1px)이라 HTML의 width·height를 고치지 않아도 됩니다.

| 사진 | 화면 | 자르는 곳 | 이유 |
|---|---|---|---|
| hub-home.jpg 1115×690 | campuspress.kr 폭 1115 | 맨 위 (0,0) | 지금 사진과 같은 '첫 화면'. 지금은 머리·메뉴·어워드 띠·에디터픽 윗부분이 들어갑니다 |
| hub-home-m.jpg 568×602 | 같은 화면 | '에디터픽' 묶음 16px 위부터 왼쪽 568px | 지금 사진은 데스크톱 사진의 (0,80)을 1:1로 자른 것이었습니다(픽셀 비교로 확인, '1.42배 확대'가 아님). 새 화면은 슬라이드가 없어지고 에디터픽이 아래로 내려가 같은 자리를 자르면 메뉴만 남습니다. 그래서 에디터픽(제목·사진·기사 제목·요약)에 맞췄습니다 |
| hub-issues.jpg 1176×960 | campuspress.kr/story 폭 1176 | 사이트 머리 바로 아래부터 | 지금 사진처럼 화면 제목과 이슈 카드 두 줄 |
| hub-issues-m.jpg 548×354 | 같은 화면 | 첫 이슈 카드(카드가 좁으면 가운데) | 지금 사진도 데스크톱 사진의 첫 카드(30,232)를 1:1로 자른 것. 새 카드는 371px로 조금 길어 아래 여백 17px이 잘립니다('모두 보기' 줄까지는 들어감) |
| net-home.jpg 1115×610 | univjournalist.network 폭 1115 | 맨 위 (0,0) | 지금 사진과 같음 |

찍기 전에 하는 일:

- 떠 있는 상자(대화상자·고정 위치) 안의 '닫기', '알림 닫기', '쓰지 않기' 단추를 누릅니다. **팝업을 먼저 닫아야 합니다.** 허브의 어워드 팝업은 모달(`<dialog>`)이라 뒤의 쿠키 띠 단추를 가립니다. 초안에서 쿠키 띠가 안 닫힌 원인이 이것이었습니다.
- '멈춤' 같은 단추가 있으면 누르고, 움직임 줄이기(reduced motion)로 엽니다. 12월 16일에는 슬라이드가 없었습니다.
- 사진 범위에 떠 있는 상자가 하나라도 남으면 **실패로 끝냅니다**(팝업이 찍힌 사진을 배포하지 않게).
- 허브는 `scrollbar-gutter: stable` 때문에 헤드리스 브라우저에서 창보다 15px 좁게 그려져 오른쪽에 빈 띠가 생깁니다. 창 폭을 그만큼 늘려 그려지는 폭을 1115(이슈 화면 1176)로 맞춥니다.
- 갈무리가 허브·대언넷의 방문 통계와 광고 측정에 잡히지 않게 Google 태그·Cloudflare 분석 등 요청을 막습니다(화면 모양에는 영향 없음).
- 사진 다섯 장이 모두 성공해야 한꺼번에 옮기고 `live.json`을 고칩니다.

화면 구성이 바뀌어 기준 요소(`#ep-front-title`, `li.story-index-item`, `header`)를 못 찾으면 실패합니다. 그때는 `capture.mjs`의 `PAGES`에서 구도를 고칩니다.

## GitHub Actions 방식을 고른 이유

- **커밋을 쌓지 않습니다.** 매시 수치·매일 사진을 커밋하면 저장소가 사진으로 불어납니다(하루 5장 × 1년). 사이트를 묶을 때만 값을 채워 `actions/deploy-pages`로 올립니다.
- **이전 상태는 배포된 사이트에 있습니다.** 매시 실행은 `https://mrhwang-dev.github.io/data/live.json`과 사진을 받아 이전 값 비교와 사진 재사용에 씁니다. 사진을 받지 못하거나 크기가 다르면 새로 찍습니다(옛 사진에 새 날짜가 붙지 않게).
- **갈무리는 하루 한 번**입니다. 마지막 갈무리 날짜(한국 시간)가 오늘보다 앞이고 지금이 06시 이후면 찍습니다. 수동 실행에서 '갈무리'를 고르면 바로 찍습니다.
- **바뀐 것이 없으면 배포하지 않습니다.** `data/live.json`을 뺀 사이트 파일의 해시를 `data/site.sha256`에 남기고 견줍니다. Pages의 '시간당 10회' 제한은 사용자 워크플로 배포에는 걸리지 않지만 배포 기록이 덜 쌓입니다.
- **실패하면 배포하지 않습니다.** 사이트는 직전 배포 그대로 남고, 실패한 실행은 GitHub가 메일로 알립니다.
- **비밀값이 필요 없습니다.** 공개 페이지만 읽고, 배포는 GitHub가 주는 토큰(`pages: write`, `id-token: write`)만 씁니다.
- **배포 범위는 지금과 같습니다.** 지금 Pages는 저장소 전체를 공개합니다(`.nojekyll`이 있어 `_시안`, `_src`도 공개). 워크플로도 `.git`, `.github`, `node_modules`만 빼고 저장소 전체를 올립니다. 개발용 폴더를 빼려면 '사이트 묶기' 단계의 `--exclude`에 더합니다.
- 사이트가 새 시안으로 바뀌어 사진 폴더가 달라지면 워크플로의 `IMG_PATH`를 고칩니다.

`site.updated_at`은 '수치를 마지막으로 읽은 시각'입니다. 비상용 수동 실행('배포된 값 다시 쓰기')으로 배포하면 그때 읽은 값과 시각이 그대로 남습니다.

## 배포 전환 절차

지금 Pages는 'Deploy from a branch'(main, `/`)입니다(12월 16일 `gh api repos/mrhwang-dev/mrhwang-dev.github.io/pages`로 확인: `build_type: legacy`). 워크플로는 Source가 'GitHub Actions'일 때만 일하므로, 합친 뒤 Source를 한 번 바꿔야 합니다.

**황치웅이 정할 것**

1. 수치는 매시, 사진은 매일 바뀌는 방식에 동의하는지
2. 사진에 그날 허브 첫 화면(어워드 띠·에디터픽 등)이 그대로 찍히는 것을 받아들이는지. 사진 설명(alt)·캡션 문구는 새 화면에 맞게 고쳐야 합니다
3. 배포에는 공개할 파일만 넣는다(2026-12-17 결정): `hwangchiwoong/`, 루트 `index.html`·`404.html`·`robots.txt`·`sitemap.xml`·`.nojekyll`·Search Console 확인 파일. `_시안`·`_src`·`tools`·`원고.md`는 저장소에만 있다. 새 공개 파일을 루트에 더하면 워크플로의 '사이트 묶기' 목록에도 넣는다
4. 실패 알림 메일: 예약 실행이 실패하면 워크플로 파일의 `cron`을 마지막으로 고친 계정으로 메일이 갑니다(꺼졌던 워크플로를 다시 켜면 켠 계정으로 바뀝니다)
5. 공개 저장소에 60일 동안 활동(커밋 등)이 없으면 GitHub가 예약 실행을 끕니다. 마지막 푸시가 11월 20일이라 합친 뒤 60일 안에 한 번은 커밋하거나, 꺼졌다는 메일을 받으면 다시 켜야 합니다(`gh workflow enable live-update.yml`)

**코디네이터가 할 일**

1. 브랜치에 커밋: `tools/live/`, `.github/workflows/live-update.yml`, `data/live.json`(처음 비교할 기준값, 갈무리 기록 없음), `package.json`, `package-lock.json`, `.gitignore`, `_시안/_자료/LIVE-CONTRACT.md`. 시험 출력 `_시안/_자료/live-test/`는 `.gitignore`에 넣어 두었습니다.
2. main에 합칩니다. Source를 바꾸기 전까지 워크플로는 경고만 남기고(초록 체크) 아무것도 하지 않고, 사이트는 지금처럼 브랜치 방식으로 배포됩니다.
3. Source를 바꿉니다. 둘 중 하나:
   - 화면: 저장소 Settings → Pages → Build and deployment → Source: **GitHub Actions**
   - 명령: `gh api -X PUT repos/mrhwang-dev/mrhwang-dev.github.io/pages -f build_type=workflow`
4. Actions 탭 → live-update → Run workflow(‘갈무리를 지금 새로 찍는다’ 체크)로 첫 배포를 합니다. 첫 실행은 배포된 `live.json`이 없어 사진을 새로 찍습니다.
5. 배포된 `https://mrhwang-dev.github.io/data/live.json`과 사진·캡션을 확인합니다.
6. Settings → Environments → `github-pages`의 배포 브랜치 규칙이 main만 허용하는지 확인합니다.

되돌리기: `gh api -X PUT repos/mrhwang-dev/mrhwang-dev.github.io/pages -f build_type=legacy -f 'source[branch]=main' -f 'source[path]=/'` (또는 화면에서 Source를 'Deploy from a branch'로). 그 뒤 워크플로는 다시 경고만 남깁니다.

## 실패했을 때 보는 곳

1. Actions 탭 → live-update → 실패한 실행 → 빨간 단계의 로그. 메시지는 한국어로 무엇을 못 읽었는지 적습니다.
2. 같은 실행의 Artifacts → `live-debug`(7일 보관): 읽은 HTML(`raw/`), 화면 전체 갈무리(`preview/`), 그때 배포돼 있던 `published-live.json`.

| 로그 | 뜻 · 할 일 |
|---|---|
| "…을 찾지 못했습니다" (fetch) | 허브·대언넷 화면 구성이 바뀜. `raw/`를 보고 `parse.mjs`를 고침 |
| "저장본으로 응답" / "저장된 집계" | 허브가 DB를 못 읽는 중. 다음 실행에서 저절로 풀림 |
| "이전 값의 절반 이하" | 잘못 읽었거나 허브에 큰 변화. 허브를 직접 열어 확인 |
| "닫지 못한 상자가 있습니다" (capture) | 새 팝업·띠가 생김. `preview/`를 보고 `capture.mjs`의 `DISMISS`를 고침 |
| "…을(를) 찾지 못했습니다. 구도를 고치십시오" | 갈무리 기준 요소가 바뀜. `capture.mjs`의 `PAGES` |
| "data-live N곳을 채우지 못했습니다" (bake) | HTML에 단 키가 틀림. LIVE-CONTRACT.md 확인 |
| "응답 403/429" | 허브 쪽 방화벽·요청 제한이 GitHub 러너를 막음(아래 위험 1) |

허브가 오래 멈췄는데 글만 고쳐 배포해야 하면, 수동 실행에서 '배포된 값 다시 쓰기'를 고릅니다. 허브를 읽지 않고 지금 배포된 값을 그때 읽은 시각 그대로 씁니다.

## 보는 순간의 실시간 값(live.js)

만들지 않았습니다. CORS가 열린 공개 통계 엔드포인트가 없어서입니다. 브라우저에서 허브 HTML을 읽을 수도 없습니다(CORS).

CampusPressHub에 다음을 더하면 만들 수 있습니다(CampusPressHub는 고치지 않았습니다).

- `GET /api/public-stats` → `{ articles, articlesKo, schools, outlets, collectedAt, source }`
  - 바닥글이 쓰는 저장된 집계(coverage summary)를 그대로 돌려줍니다. 요청마다 DB를 세지 않습니다.
  - `source`가 `snapshot`이면 저장본이라는 뜻(포트폴리오는 이때 값을 바꾸지 않음).
  - 헤더: `Access-Control-Allow-Origin: https://mrhwang-dev.github.io`, `Cache-Control: public, max-age=300`.
  - `robots.txt`의 `/api/` 차단은 그대로 둬도 됩니다(브라우저 요청은 로봇이 아님).
- 그러면 `live.js`가 페이지를 열 때 이 값을 받아 수치 키(`hub.articles`, `hub.articles_man`, `hub.articles_ko`, `hub.universities`, `hub.outlets`, `hub.collected_at`)만 고치고, 실패하면 HTML 값을 그대로 둡니다. 포맷 규칙은 `lib.mjs`의 `FORMATS`를 그대로 옮기면 됩니다.

## 남은 위험

1. **허브 앞단(Cloudflare)이 GitHub 러너를 막을 수 있습니다.** 이 서버(Azure)에서는 막히지 않았지만 GitHub에서는 아직 돌려 보지 않았습니다. 막히면 fetch가 403으로 실패하고 알림이 옵니다.
2. 허브·대언넷의 화면 구성이 바뀌면 읽기·갈무리가 실패합니다(조용히 넘어가지 않고 실패로 끝남). 고칠 때까지 사이트는 직전 배포에 머뭅니다.
3. GitHub 예약 실행은 붐비면 늦어지거나 빠집니다. 60일 비활성 규칙(위 '황치웅이 정할 것' 5).
4. 사진에는 그날 허브 첫 화면이 그대로 찍힙니다. 기사·광고 띠가 매일 바뀝니다.
5. 영어·일본어 쪽은 번역 빌드(`_src/build_i18n.py`)가 `data-live` 요소를 비운 채 번역하고 언어별로 bake합니다. `data-live`가 낀 문장은 번역표(`_src/i18n.py`)에 문장 전체(HTML 포함)를 키로 둡니다. 한국어 원고에서 이런 문장을 고치면 번역표의 키도 같이 고쳐야 하고, 빠지면 빌드가 '한글이 남았다'며 멈춥니다.
6. 이 서버의 시험은 크로미움 헤드리스 셸 1208, CI는 playwright-core 1.65.0이 받는 1254입니다. 글자 렌더링이 아주 조금 다를 수 있습니다.
