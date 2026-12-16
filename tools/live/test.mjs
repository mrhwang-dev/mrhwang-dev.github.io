// 자동 갱신 장치 시험. 네트워크를 쓰지 않는다. 실행: node --test tools/live/test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FORMATS, formatKey, datetimeAttr, kstIso, keysTable, jpegSize } from './lib.mjs';
import { parseFooter, parseArticlesKo, parseTransparency, parseNetwork, toInt } from './parse.mjs';
import { bakeHtml } from './bake.mjs';
import { captureDue } from './plan.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const fx = name => readFileSync(join(here, 'fixtures', name), 'utf8');

/** 시험 자료로 만든 live.json(fetch.mjs --from-dir) + 갈무리 기록. */
function sampleLive() {
  const dir = mkdtempSync(join(tmpdir(), 'live-test-'));
  const out = join(dir, 'live.json');
  execFileSync(process.execPath, [join(here, 'fetch.mjs'), '--from-dir', join(here, 'fixtures'), '--out', out], { stdio: 'pipe' });
  const live = JSON.parse(readFileSync(out, 'utf8'));
  const at = '2026-12-16T23:35:34+09:00';
  live.shots = Object.fromEntries(['hub_home', 'hub_home_m', 'hub_issues', 'hub_issues_m', 'net_home'].map(id => [id, { file: `${id}.jpg`, captured_at: at, source: 'x', size: [1, 1] }]));
  live.generated_at = '2026-12-16T23:33:57+09:00';
  return { live, dir, out };
}

test('허브 바닥글을 읽는다', () => {
  const f = parseFooter(fx('articles.html'));
  assert.equal(f.articles, 881402);
  assert.equal(f.universities, 233);
  assert.equal(f.outlets, 477);
  assert.equal(f.collected_at, '2026-12-16T12:41:05+09:00');
});

test('바닥글이 저장본("미리 받아 둔 목록")이면 실패한다', () => {
  const html = fx('articles.html').replace('마지막 수집', '미리 받아 둔 목록');
  assert.throws(() => parseFooter(html), /저장본/);
});

test('바닥글에 기사 수가 없으면(수집 대학 표기) 실패한다', () => {
  const html = fx('articles.html').replace(/기사 881,402건 · 대학/, '수집 대학');
  assert.throws(() => parseFooter(html), /찾지 못했습니다/);
});

test('국문 기사 수는 "국문" 라벨로 읽는다', () => {
  assert.equal(parseArticlesKo(fx('articles.html')).articles_ko, 730771);
  // 목록 머리가 없으면 화면 전체에서 한 가지 값일 때만 쓴다
  const noHead = fx('articles.html').replace('id="list-title"', 'id="x"');
  assert.equal(parseArticlesKo(noHead).articles_ko, 730771);
  assert.throws(() => parseArticlesKo(noHead + '<p>국문 12건</p>'), /여러 값/);
  assert.throws(() => parseArticlesKo('<html></html>'), /찾지 못했습니다/);
});

test('투명성 보고서를 읽는다', () => {
  const t = parseTransparency(fx('transparency.html'));
  assert.equal(t.as_of, '2026-12-16');
  assert.equal(t.stopped_outlets, 14);
  assert.deepEqual(t.quarters[0], {
    year: 2026, quarter: 4, from: '2026-10-01', to: '2026-12-16', in_progress: true,
    corrections: 3, byline: 0, exclusions: 0, processed: 3,
    avg: { under_one_day: true, days: null, none: false, label_ko: '하루 안' },
  });
  assert.deepEqual(t.recent30, { articles: 6098, universities: 155, outlets: 299, from: '2026-11-17', to: '2026-12-16' });
  assert.equal(t.total.articles, 881402);
});

test('투명성 보고서가 저장된 집계("집계")면 실패한다', () => {
  assert.throws(() => parseTransparency(fx('transparency.html').replace(/2026\.12\.16(<!-- -->)? (<!-- -->)?현재/, '2026.12.16 집계')), /저장된 집계/);
});

test('분기가 여럿이면 최근 분기가 맨 앞이다', () => {
  const html = fx('transparency.html');
  const q4 = html.match(/<section aria-labelledby="q-2026-4">[\s\S]*?<\/section>/)[0];
  const q1 = q4.replace(/2026-4/g, '2027-1').replace(/>4</g, '>1<').replace(/2026(<!-- -->)?년 (<!-- -->)?4/, '2027년 1').replace(/>3(<!-- -->)?건/g, '>0건').replace('<dd>하루 안</dd>', '<dd class="is-text">처리한 요청 없음</dd>');
  const t = parseTransparency(html.replace(q4, q1 + q4));
  assert.equal(t.quarters.length, 2);
  assert.equal(`${t.quarters[0].year}-${t.quarters[0].quarter}`, '2027-1');
  assert.equal(t.quarters[0].avg.none, true);
  assert.equal(t.quarters[1].corrections, 3);
});

test('대언넷 활동 수를 읽고 두 숫자를 맞춰 본다', () => {
  const n = parseNetwork(fx('network.html'));
  assert.equal(n.activities, 313);
  assert.deepEqual(n.warnings, []);
  assert.match(parseNetwork(fx('network.html').replace('<dd class="num">313', '<dd class="num">300')).warnings[0], /다릅니다/);
});

test('숫자가 아니면 실패한다', () => {
  assert.equal(toInt('881,402', 'x'), 881402);
  assert.throws(() => toInt('88만', 'x'), /숫자가 아닙니다/);
  assert.throws(() => toInt('1,23', 'x'), /숫자가 아닙니다/);
});

test('fetch.mjs: 이전 값의 절반 이하면 실패하고 live.json을 고치지 않는다', () => {
  const { out } = sampleLive();
  const prev = JSON.parse(readFileSync(out, 'utf8'));
  prev.hub.articles.value = 2000000; // 지금 값 881,402는 이 값의 절반 이하
  const prevPath = out.replace('live.json', 'prev.json');
  writeFileSync(prevPath, JSON.stringify(prev));
  const before = readFileSync(out, 'utf8');
  const r = spawnSync(process.execPath, [join(here, 'fetch.mjs'), '--from-dir', join(here, 'fixtures'), '--out', out, '--prev', prevPath], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /절반 이하/);
  assert.equal(readFileSync(out, 'utf8'), before);
});

test('fetch.mjs: 바닥글과 투명성 보고서 기사 수가 5% 넘게 다르면 실패한다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'live-fx-'));
  for (const n of ['articles', 'network']) writeFileSync(join(dir, `${n}.html`), fx(`${n}.html`));
  writeFileSync(join(dir, 'transparency.html'), fx('transparency.html').replace('기사 <strong>881,402', '기사 <strong>781,402'));
  const r = spawnSync(process.execPath, [join(here, 'fetch.mjs'), '--from-dir', dir, '--out', join(dir, 'live.json')], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /5% 넘게/);
  assert.equal(existsSync(join(dir, 'live.json')), false);
});

test('fetch.mjs --reuse: 값과 읽은 시각을 그대로 옮긴다', () => {
  const { out, dir } = sampleLive();
  const target = join(dir, 'reused.json');
  execFileSync(process.execPath, [join(here, 'fetch.mjs'), '--out', target, '--reuse', out], { stdio: 'pipe' });
  const a = JSON.parse(readFileSync(out, 'utf8')), b = JSON.parse(readFileSync(target, 'utf8'));
  assert.equal(b.generated_at, a.generated_at);
  assert.equal(b.hub.articles.read_at, a.hub.articles.read_at);
  assert.ok(b.reused_at);
});

test('표기: 언어별', () => {
  assert.equal(FORMATS.number(881402), '881,402');
  assert.equal(FORMATS.man(881402, 'ko'), '88만');
  assert.equal(FORMATS.man(889999, 'ko'), '88만'); // 내림
  assert.equal(FORMATS.man(881402, 'ja'), '88万');
  assert.equal(FORMATS.man(881402, 'en'), '880,000');
  const t = '2026-12-16T03:41:05.656Z'; // 한국 시간 12:41
  assert.equal(FORMATS.date(t, 'ko'), '2026년 12월 16일');
  assert.equal(FORMATS.date(t, 'en'), 'December 16, 2026');
  assert.equal(FORMATS.date(t, 'ja'), '2026年12月16日');
  assert.equal(FORMATS['date-weekday'](t, 'ko'), '2026년 12월 16일 수요일');
  assert.equal(FORMATS['date-weekday'](t, 'en'), 'Wednesday, December 16, 2026');
  assert.equal(FORMATS['date-weekday'](t, 'ja'), '2026年12月16日（水）');
  assert.equal(FORMATS.datetime(t, 'ko'), '2026년 12월 16일 12:41');
  assert.equal(FORMATS['datetime-dot'](t, 'ko'), '2026.12.16 12:41');
  assert.equal(FORMATS.month('2026-12-31T15:30:00Z', 'ko'), '2027년 1월'); // UTC 12월 31일 밤은 한국에서 1월 1일
  assert.equal(FORMATS.quarter({ year: 2026, quarter: 4 }, 'en'), 'Q4 2026');
  assert.equal(FORMATS.avg({ under_one_day: true }, 'ja'), '1日以内');
  assert.equal(FORMATS.avg({ days: 2.5 }, 'ko'), '2.5일');
  assert.throws(() => FORMATS.time('2026-12-16', 'ko'), /시각이 없는 날짜/);
  assert.equal(datetimeAttr(t, 'date'), '2026-12-16');
  assert.equal(datetimeAttr(t, 'datetime'), '2026-12-16T12:41+09:00');
  assert.equal(datetimeAttr(t, 'month'), '2026-12');
  assert.equal(datetimeAttr(881402, 'number'), null);
  assert.equal(kstIso(new Date('2026-12-16T15:00:00Z')), '2026-12-17T00:00:00+09:00');
});

test('키: 분기 키와 모르는 키', () => {
  const { live } = sampleLive();
  assert.equal(formatKey(live, 'hub.q.corrections', null, 'ko').text, '3');
  assert.equal(formatKey(live, 'hub.q_2026_4.label', null, 'ko').text, '2026년 4분기');
  assert.equal(formatKey(live, 'hub.q_2026_4.avg', null, 'en').text, 'within a day');
  assert.equal(formatKey(live, 'hub.recent30_articles', null, 'ko').text, '6,098');
  assert.equal(formatKey(live, 'shots.captured_at', null, 'ko').text, '2026년 12월 16일');
  assert.equal(formatKey(live, 'site.updated_at', null, 'en').text, 'December 16, 2026');
  assert.throws(() => formatKey(live, 'hub.q_2025_1.corrections', null, 'ko'), /2025년 1분기 집계가 없습니다/);
  assert.throws(() => formatKey(live, 'hub.articlez', null, 'ko'), /모르는 키/);
  assert.throws(() => formatKey(live, 'hub.universities', 'man', 'ko'), /쓸 수 없습니다/);
  delete live.shots;
  assert.throws(() => formatKey(live, 'shots.hub_home.captured_at', null, 'ko'), /값이 없습니다/);
});

test('채우기: 글자·time·속성 틀, 언어, 다시 채워도 같다', () => {
  const { live } = sampleLive();
  const html = `<!DOCTYPE html><html lang="ja"><head>
<title data-live-tpl="記事{hub.articles_man}件">記事85万件</title>
<meta name="description" content="旧" data-live-attr-content="{hub.universities}大学、{hub.outlets}メディア">
<script type="application/ld+json">{"x":"<span data-live=\\"nope\\">"}</script>
</head><body>
<!-- <span data-live="nope">주석 안은 건너뛴다</span> -->
<p><span class="n" data-live="hub.articles">853,627</span> / <span data-live="hub.articles_ko" data-live-lang="ko">1</span></p>
<p><time data-live="shots.hub_home.captured_at" datetime="2026-11-20">2026年11月20日</time></p>
<p><time data-live="hub.collected_at" data-live-format="datetime-dot">x</time></p>
<img src="a.jpg" alt="old" data-live-attr-alt='{hub.articles} "件"'>
</body></html>`;
  const r = bakeHtml(html, live, 't.html');
  assert.deepEqual(r.errors, []);
  assert.equal(r.count, 7);
  assert.match(r.html, /<title data-live-tpl="記事\{hub.articles_man\}件">記事88万件<\/title>/);
  assert.match(r.html, /content="233大学、477メディア"/);
  assert.match(r.html, /data-live="hub.articles">881,402</);
  assert.match(r.html, /data-live-lang="ko">730,771</);
  assert.match(r.html, /datetime="2026-12-16">2026年12月16日</);
  assert.match(r.html, /data-live-format="datetime-dot" datetime="2026-12-16T12:41\+09:00">2026.12.16 12:41</);
  assert.match(r.html, /alt="881,402 &quot;件&quot;"/);
  assert.match(r.html, /주석 안은 건너뛴다/);
  assert.match(r.html, /data-live=\\"nope\\"/);
  const again = bakeHtml(r.html, live, 't.html');
  assert.equal(again.html, r.html);
});

test('채우기: 잘못 단 data-live는 모두 오류로 모은다', () => {
  const { live } = sampleLive();
  const html = `<html lang="ko"><body>
<span data-live="hub.nope">1</span>
<span data-live="hub.articles"><b>1</b></span>
<img data-live="hub.articles">
<span data-live="hub.articles" data-live-tpl="{hub.articles}">1</span>
<span data-live-tpl="틀에 키가 없음">1</span>
</body></html>`;
  const r = bakeHtml(html, live, 'bad.html');
  assert.equal(r.errors.length, 5);
  assert.match(r.errors.join('\n'), /모르는 키/);
  assert.match(r.errors.join('\n'), /글자만/);
  assert.match(r.errors.join('\n'), /글자가 없습니다/);
  assert.match(r.errors.join('\n'), /함께 쓸 수 없습니다/);
  assert.match(r.errors.join('\n'), /틀에 \{키\}가 없습니다/);
  assert.equal(bakeHtml('<p data-live="hub.articles">1</p>', live, 'x').errors[0].includes('언어'), true);
});

test('갈무리 계획: 하루 한 번, 06시 이후', () => {
  const shots = Object.fromEntries(['hub_home', 'hub_home_m', 'hub_issues', 'hub_issues_m', 'net_home'].map(id => [id, { captured_at: '2026-12-16T06:30:00+09:00' }]));
  assert.equal(captureDue(shots, new Date('2026-12-16T23:00:00+09:00')).due, false);
  assert.equal(captureDue(shots, new Date('2026-12-17T05:30:00+09:00')).due, false);
  assert.equal(captureDue(shots, new Date('2026-12-17T06:10:00+09:00')).due, true);
  assert.equal(captureDue(shots, new Date('2026-12-16T23:00:00+09:00'), true).due, true);
  assert.equal(captureDue(undefined, new Date()).due, true);
  assert.equal(captureDue({ ...shots, net_home: undefined }, new Date('2026-12-16T23:00:00+09:00')).due, true);
});

test('JPEG 크기 읽기', () => {
  assert.deepEqual(jpegSize(readFileSync(join(here, 'fixtures', 'tiny.jpg'))), { w: 12, h: 8 });
  assert.throws(() => jpegSize(Buffer.from('not a jpeg')), /JPEG 파일이 아닙니다/);
});

test('LIVE-CONTRACT.md의 키 표가 lib.mjs의 키 목록과 같다', t => {
  const path = join(root, '_시안', '_자료', 'LIVE-CONTRACT.md');
  if (!existsSync(path)) return t.skip('LIVE-CONTRACT.md가 없습니다(시안 폴더를 옮겼다면 이 경로를 고치십시오)');
  const doc = readFileSync(path, 'utf8');
  const m = doc.match(/<!-- keys:start -->\n([\s\S]*?)\n<!-- keys:end -->/);
  assert.ok(m, 'LIVE-CONTRACT.md에 <!-- keys:start --> … <!-- keys:end --> 표시가 없습니다');
  assert.equal(m[1], keysTable(), '키 표가 다릅니다. node tools/live/bake.mjs --print-keys 결과로 바꾸십시오');
});
