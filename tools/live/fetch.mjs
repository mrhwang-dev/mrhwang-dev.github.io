#!/usr/bin/env node
// 라이브 값 수집: 공개 페이지 세 곳을 한 번씩 읽어 data/live.json을 만든다.
// 사용: node tools/live/fetch.mjs [--out data/live.json] [--prev <이전 live.json>] [--from-dir <저장한 HTML 폴더>] [--save-raw <폴더>]
//   --prev      절반 이하로 줄었는지 견줄 이전 값(생략하면 --out 파일).
//   --from-dir  네트워크 대신 저장한 HTML(articles.html, transparency.html, network.html)을 읽는다(시험용).
//   --save-raw  읽은 HTML을 이 폴더에 남긴다(실패 원인 확인용).
//   --reuse     페이지를 읽지 않고 이 live.json(예: 지금 배포된 것)의 값을 읽은 시각 그대로 다시 쓴다. 허브가 멈췄을 때 글만 배포하는 비상용.
// 읽지 못하거나 값이 말이 안 되면 live.json을 고치지 않고 종료 코드 1로 끝난다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { kstIso, readJsonIfExists, writeJsonAtomic } from './lib.mjs';
import { parseFooter, parseArticlesKo, parseTransparency, parseNetwork } from './parse.mjs';

export const SOURCES = {
  articles: 'https://campuspress.kr/articles',
  transparency: 'https://campuspress.kr/transparency',
  network: 'https://univjournalist.network/',
};
const UA = 'Mozilla/5.0 (compatible; portfolio-live-fetch/1.0)';

const { values: args } = parseArgs({
  options: {
    out: { type: 'string', default: 'data/live.json' },
    prev: { type: 'string' },
    'from-dir': { type: 'string' },
    'save-raw': { type: 'string' },
    reuse: { type: 'string' },
  },
});

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** 한 페이지를 읽는다. 연결 오류·5xx·429면 10초 뒤 한 번만 다시 읽는다. */
async function get(name) {
  if (args['from-dir']) {
    const file = join(args['from-dir'], `${name}.html`);
    return { html: readFileSync(file, 'utf8'), read_at: kstIso(), source: SOURCES[name] };
  }
  const url = SOURCES[name];
  let last;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'text/html', 'accept-language': 'ko-KR,ko;q=0.9' },
        redirect: 'follow',
        signal: AbortSignal.timeout(30000),
      });
      const html = await res.text();
      if (res.status === 200 && /text\/html/.test(res.headers.get('content-type') || '')) {
        if (args['save-raw']) {
          mkdirSync(args['save-raw'], { recursive: true });
          writeFileSync(join(args['save-raw'], `${name}.html`), html);
        }
        return { html, read_at: kstIso(), source: url };
      }
      last = new Error(`${url} 응답 ${res.status} ${res.headers.get('content-type') || ''}`);
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      last = new Error(`${url} 읽기 실패: ${e.message}`);
    }
    if (attempt === 1) await sleep(10000);
  }
  throw last;
}

const reading = (value, page, where) => ({ value, source: page.source, read_at: page.read_at, where });

/** 이전 값과 견주기: 절반 이하로 줄거나 세 배 넘게 늘면 잘못 읽은 것으로 본다. */
function compare(errors, label, now, before) {
  if (typeof before !== 'number' || before <= 0) return;
  if (now <= before / 2) errors.push(`${label}: ${before} → ${now}. 이전 값의 절반 이하입니다`);
  else if (now > before * 3) errors.push(`${label}: ${before} → ${now}. 이전 값의 세 배를 넘습니다`);
}

function range(errors, label, v, min, max) {
  if (!(v >= min && v <= max)) errors.push(`${label}: ${v}. 있을 수 있는 범위(${min}~${max})를 벗어났습니다`);
}

/** --reuse: 값은 그때 읽은 것(read_at 그대로), 갈무리 기록은 지금 out 파일의 것을 쓴다. */
function reuse() {
  const old = readJsonIfExists(args.reuse);
  if (!old?.hub?.articles?.value || !old?.net?.activities?.value) throw new Error(`${args.reuse}에 다시 쓸 값이 없습니다`);
  const existing = readJsonIfExists(args.out);
  const { shots: _ignored, ...values } = old;
  writeJsonAtomic(args.out, { ...values, reused_at: kstIso(), ...(existing?.shots ? { shots: existing.shots } : {}) });
  console.log(`페이지를 읽지 않고 ${args.reuse}의 값(만든 시각 ${old.generated_at})을 그대로 썼습니다: ${args.out}`);
}

async function main() {
  if (args.reuse) return reuse();
  const errors = [];
  const warnings = [];
  const pages = {};
  // 페이지 세 곳을 차례로, 사이에 1초씩 쉬며 읽는다(한 번 실행에 요청 세 번).
  for (const name of Object.keys(SOURCES)) {
    pages[name] = await get(name);
    if (!args['from-dir']) await sleep(1000);
  }

  const foot = parseFooter(pages.articles.html);
  const ko = parseArticlesKo(pages.articles.html);
  const tr = parseTransparency(pages.transparency.html);
  const footTr = parseFooter(pages.transparency.html);
  const net = parseNetwork(pages.network.html);
  warnings.push(...net.warnings);

  // 말이 되는지 보기
  range(errors, '모은 기사', foot.articles, 100000, 20000000);
  range(errors, '대학', foot.universities, 50, 2000);
  range(errors, '언론', foot.outlets, 50, 5000);
  range(errors, '국문 기사', ko.articles_ko, 50000, foot.articles);
  range(errors, '수집을 멈춘 언론', tr.stopped_outlets, 0, foot.outlets);
  range(errors, '최근 30일 기사', tr.recent30.articles, 0, foot.articles);
  range(errors, '대언넷 활동 기록', net.activities, 10, 100000);
  // 같은 허브의 두 화면이 크게 다르면 어느 한쪽을 잘못 읽은 것이다.
  for (const [label, a, b] of [
    ['바닥글(/articles)과 바닥글(/transparency)의 기사 수', foot.articles, footTr.articles],
    ['바닥글과 투명성 보고서 전체 기간의 기사 수', foot.articles, tr.total.articles],
    ['바닥글과 투명성 보고서 전체 기간의 대학 수', foot.universities, tr.total.universities],
    ['바닥글과 투명성 보고서 전체 기간의 언론 수', foot.outlets, tr.total.outlets],
  ]) if (Math.abs(a - b) / Math.max(a, b) > 0.05) errors.push(`${label}가 5% 넘게 다릅니다: ${a} / ${b}`);
  const collectedAge = Date.now() - Date.parse(foot.collected_at);
  if (collectedAge < -10 * 60000) errors.push(`허브의 마지막 수집 시각이 미래입니다: ${foot.collected_at}`);
  else if (collectedAge > 48 * 3600000) warnings.push(`허브의 마지막 수집이 48시간 넘게 지났습니다: ${foot.collected_at} (값은 그대로 씁니다)`);

  const prevPath = args.prev || args.out;
  const prev = readJsonIfExists(prevPath);
  if (prev) {
    const pv = (sec, key) => prev?.[sec]?.[key]?.value;
    compare(errors, '모은 기사', foot.articles, pv('hub', 'articles'));
    compare(errors, '국문 기사', ko.articles_ko, pv('hub', 'articles_ko'));
    compare(errors, '대학', foot.universities, pv('hub', 'universities'));
    compare(errors, '언론', foot.outlets, pv('hub', 'outlets'));
    compare(errors, '대언넷 활동 기록', net.activities, pv('net', 'activities'));
  } else warnings.push(`이전 값(${prevPath})이 없어 절반 이하 검사를 건너뜁니다`);

  if (errors.length) throw new Error(`값이 말이 되지 않습니다:\n- ${errors.join('\n- ')}`);

  const A = pages.articles, T = pages.transparency, N = pages.network;
  const existing = readJsonIfExists(args.out);
  const live = {
    schema: 1,
    generated_at: kstIso(),
    note: '자동 갱신 장치(tools/live)가 만든 파일입니다. 손으로 고치지 마십시오.',
    hub: {
      articles: reading(foot.articles, A, '바닥글 "기사 N건"'),
      articles_ko: reading(ko.articles_ko, A, '/articles 목록 머리 "국문 N건"'),
      universities: reading(foot.universities, A, '바닥글 "대학 N곳"'),
      outlets: reading(foot.outlets, A, '바닥글 "언론 N곳"'),
      collected_at: reading(foot.collected_at, A, '바닥글 "마지막 수집"'),
      stopped_outlets: reading(tr.stopped_outlets, T, '"수집을 멈춘 언론"'),
      recent30: reading(tr.recent30, T, '"모은 기사의 분포" 최근 30일'),
      total: reading(tr.total, T, '"모은 기사의 분포" 전체 기간(바닥글과 맞춰 보는 값)'),
      quarters: { ...reading(tr.quarters, T, '"분기 요청 처리"(최근 분기가 맨 앞)'), as_of: tr.as_of },
    },
    net: {
      activities: reading(net.activities, N, '홈 "최신 활동 · 전체 N건 보기"'),
    },
    // 갈무리 기록은 capture.mjs가 쓴다. 여기서는 그대로 둔다.
    ...(existing?.shots ? { shots: existing.shots } : {}),
  };
  writeJsonAtomic(args.out, live);

  const q = tr.quarters[0];
  console.log(`live.json을 썼습니다: ${args.out}`);
  console.log(`  허브  기사 ${foot.articles.toLocaleString('en-US')} · 국문 ${ko.articles_ko.toLocaleString('en-US')} · 대학 ${foot.universities} · 언론 ${foot.outlets} · 마지막 수집 ${foot.collected_at}`);
  console.log(`  허브  ${q.year}년 ${q.quarter}분기 정정 ${q.corrections} · 표기 ${q.byline} · 제외 ${q.exclusions} · 처리 ${q.processed} · 평균 ${q.avg.label_ko}${q.in_progress ? ' (진행 중)' : ''}`);
  console.log(`  허브  멈춘 언론 ${tr.stopped_outlets} · 최근 30일 기사 ${tr.recent30.articles} (${tr.recent30.from}~${tr.recent30.to})`);
  console.log(`  대언넷 활동 기록 ${net.activities}`);
  for (const w of warnings) console.log(`  알림: ${w}`);
}

main().catch(e => {
  console.error(`실패: ${e.message}`);
  console.error('live.json은 고치지 않았습니다.');
  process.exit(1);
});
