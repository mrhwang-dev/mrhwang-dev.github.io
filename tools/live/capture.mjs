#!/usr/bin/env node
// 라이브 화면 갈무리: 사진 다섯 장을 지금 파일과 같은 크기로 찍고, 찍은 시각을 live.json의 shots에 남긴다.
// 사용: node tools/live/capture.mjs --out-dir <사진 폴더> [--live data/live.json] [--preview-dir <폴더>]
//   --out-dir      사진을 쓸 폴더(예: CI에서는 _site/hwangchiwoong/img). 다섯 장이 모두 성공해야 한꺼번에 옮긴다.
//   --preview-dir  확인용으로 화면 전체(1장씩)를 PNG로 남긴다.
// 환경 변수: PLAYWRIGHT_CHROMIUM_PATH(브라우저 실행 파일), PLAYWRIGHT_CORE_PATH(playwright-core 위치).
// 이 서버에서는 메모리 여유(MemAvailable)가 3GB 미만이면 띄우지 않는다(CI에서는 건너뜀).
import { createRequire } from 'node:module';
import { readFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { kstIso, readJsonIfExists, writeJsonAtomic, jpegSize } from './lib.mjs';

const { values: args } = parseArgs({
  options: {
    'out-dir': { type: 'string' },
    live: { type: 'string', default: 'data/live.json' },
    'preview-dir': { type: 'string' },
    'skip-mem-check': { type: 'boolean', default: false },
  },
});
if (!args['out-dir']) {
  console.error('사용: node tools/live/capture.mjs --out-dir <사진 폴더> [--live data/live.json] [--preview-dir <폴더>]');
  process.exit(2);
}

/**
 * 찍을 화면과 구도. 구도를 고른 이유는 tools/live/README.md '갈무리 구도'에 적었다.
 * layoutWidth: 페이지가 실제로 그려지는 폭(허브는 scrollbar-gutter 때문에 창 폭보다 15px 좁게 그려져, 창 폭을 늘려 맞춘다).
 * clip(page): 사진의 왼쪽 위(CSS px). 크기는 w×h로 고정(배율 1)이라 HTML의 width·height를 고치지 않아도 된다.
 */
const PAGES = [
  {
    url: 'https://campuspress.kr/',
    layoutWidth: 1115,
    height: 1200,
    shots: [
      { id: 'hub_home', file: 'hub-home.jpg', w: 1115, h: 690, clip: async () => ({ x: 0, y: 0 }) },
      {
        // 첫 화면의 '에디터픽' 묶음(제목·사진·기사 제목·요약)을 왼쪽 단만 1:1로 자른다.
        id: 'hub_home_m', file: 'hub-home-m.jpg', w: 568, h: 602,
        clip: async page => {
          const r = await rect(page, '#ep-front-title', '에디터픽 제목(#ep-front-title)', 'section');
          return { x: 0, y: r.top - 16 };
        },
      },
    ],
  },
  {
    url: 'https://campuspress.kr/story',
    layoutWidth: 1176,
    height: 1300,
    shots: [
      {
        // 사이트 머리(로고·메뉴) 아래, 화면 제목부터 이슈 카드 두 줄까지.
        id: 'hub_issues', file: 'hub-issues.jpg', w: 1176, h: 960,
        clip: async page => {
          const r = await rect(page, 'header', '사이트 머리(header)');
          return { x: 0, y: r.bottom };
        },
      },
      {
        // 첫 이슈 카드 하나. 카드가 사진보다 좁으면 가운데에 둔다.
        id: 'hub_issues_m', file: 'hub-issues-m.jpg', w: 548, h: 354,
        clip: async page => {
          const r = await rect(page, 'li.story-index-item', '첫 이슈 카드(li.story-index-item)');
          return { x: Math.round(r.left - (548 - r.width) / 2), y: r.top - 1 };
        },
      },
    ],
  },
  {
    url: 'https://univjournalist.network/',
    layoutWidth: 1115,
    height: 1000,
    shots: [{ id: 'net_home', file: 'net-home.jpg', w: 1115, h: 610, clip: async () => ({ x: 0, y: 0 }) }],
  },
];

// 갈무리가 허브·대언넷의 방문 통계와 광고 측정에 잡히지 않게 분석·광고 요청을 막는다(화면 모양에는 영향 없음).
const BLOCK = /(googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|googleadservices\.com|googlesyndication\.com|google\.com\/(ccm|pagead)|cloudflareinsights\.com|connect\.facebook\.net|facebook\.com\/tr|wcs\.naver\.net)/;

// 닫을 단추: 팝업·쿠키 띠처럼 화면 위에 떠 있는 상자 안의 단추만 누른다(본문의 같은 이름 단추는 건드리지 않는다).
const DISMISS = /^(닫기|알림 닫기|쓰지 않기)$/;
const PAUSE = /^(멈춤|일시 ?정지|정지|슬라이드 멈춤|pause)$/i;

function memAvailableMb() {
  try {
    const m = readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+) kB/);
    return m ? Math.floor(+m[1] / 1024) : null;
  } catch { return null; }
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const id of ['playwright-core', process.env.PLAYWRIGHT_CORE_PATH].filter(Boolean)) {
    try { return require(id); } catch { /* 다음 후보 */ }
  }
  throw new Error('playwright-core를 찾지 못했습니다. npm ci를 하거나 PLAYWRIGHT_CORE_PATH를 지정하십시오');
}

/** 선택자로 찾은 첫 요소(within이 있으면 그 조상)의 위치. 없으면 구도를 고쳐야 한다는 오류. */
async function rect(page, selector, what, within) {
  const r = await page.evaluate(([sel, up]) => {
    const el = document.querySelector(sel);
    const box = (up ? el?.closest(up) : null) || el;
    if (!box) return null;
    const b = box.getBoundingClientRect();
    return { left: Math.round(b.left), top: Math.round(b.top + scrollY), width: Math.round(b.width), height: Math.round(b.height), bottom: Math.round(b.bottom + scrollY) };
  }, [selector, within || null]);
  if (!r) throw new Error(`${page.url()}에서 ${what}을(를) 찾지 못했습니다. 화면 구성이 바뀌었으니 capture.mjs의 구도를 고치십시오`);
  return r;
}

/** 떠 있는 상자(대화상자·고정 위치) 안의, 지금 보이는 닫기·쓰지 않기·멈춤 단추에 표시를 붙여 돌려준다. 대화상자 안 단추가 먼저다. */
async function markButtons(page, pattern) {
  return page.evaluate(([src, flags]) => {
    const re = new RegExp(src, flags);
    const floating = el => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (e.tagName === 'DIALOG' || e.getAttribute('role') === 'dialog' || e.getAttribute('aria-modal') === 'true') return 2;
        const pos = getComputedStyle(e).position;
        if (pos === 'fixed' || pos === 'sticky') return 1;
      }
      return 0;
    };
    const out = [];
    document.querySelectorAll('[data-live-dismiss]').forEach(e => e.removeAttribute('data-live-dismiss'));
    for (const b of document.querySelectorAll('button, [role="button"]')) {
      const name = (b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').trim();
      const r = b.getBoundingClientRect();
      if (!re.test(name) || !r.width || !r.height || getComputedStyle(b).visibility === 'hidden') continue;
      const level = floating(b);
      if (!level) continue;
      b.setAttribute('data-live-dismiss', String(out.length));
      out.push({ i: out.length, name, level });
    }
    return out.sort((a, b) => b.level - a.level);
  }, [pattern.source, pattern.flags]);
}

async function clickMarked(page, list) {
  for (const b of list) {
    await page.locator(`[data-live-dismiss="${b.i}"]`).click({ timeout: 5000 });
    await page.waitForTimeout(400);
  }
}

/** 사진 범위에 떠 있는 상자가 남았는지. 사이트 머리(header)와 4px 이하 띠(불러오기 막대)는 화면의 일부로 본다. */
async function leftovers(page, clip) {
  return page.evaluate(c => {
    const out = [];
    if (document.querySelector('dialog[open]')) out.push('열린 대화상자(dialog[open])');
    for (const e of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(e);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      if (e.tagName === 'HEADER' || e.closest('header')) continue;
      const r = e.getBoundingClientRect();
      if (r.height <= 4 || r.width <= 4) continue;
      const top = r.top + scrollY, bottom = r.bottom + scrollY;
      if (r.right <= c.x || r.left >= c.x + c.width || bottom <= c.y || top >= c.y + c.height) continue;
      out.push(`${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]} "${(e.innerText || '').trim().slice(0, 40)}"`);
    }
    return out;
  }, clip);
}

/** 화면 안 그림이 다 뜰 때까지(최대 15초) 기다린다. 끝내 안 뜬 그림 수를 돌려준다. */
async function waitImages(page) {
  return page.evaluate(() => new Promise(resolve => {
    const inView = [...document.images].filter(i => { const r = i.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; });
    const done = () => resolve(inView.filter(i => !i.complete || !i.naturalWidth).length);
    const pending = inView.filter(i => !i.complete);
    if (!pending.length) return done();
    let left = pending.length;
    const t = setTimeout(done, 15000);
    for (const i of pending) {
      const fin = () => { if (--left === 0) { clearTimeout(t); done(); } };
      i.addEventListener('load', fin, { once: true });
      i.addEventListener('error', fin, { once: true });
    }
  }));
}

async function main() {
  if (!process.env.CI && !args['skip-mem-check']) {
    const mb = memAvailableMb();
    if (mb !== null && mb < 3072) throw new Error(`메모리 여유가 ${mb}MB입니다. 3GB 이상일 때 다시 실행하십시오`);
  }
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--hide-scrollbars'],
  });
  const work = mkdtempSync(join(tmpdir(), 'live-capture-'));
  const shots = {};
  const notes = [];
  try {
    for (const pg of PAGES) {
      const ctx = await browser.newContext({
        viewport: { width: pg.layoutWidth, height: pg.height },
        deviceScaleFactor: 1, locale: 'ko-KR', timezoneId: 'Asia/Seoul', colorScheme: 'light', reducedMotion: 'reduce',
      });
      await ctx.route(BLOCK, r => r.abort());
      const page = await ctx.newPage();
      await page.goto(pg.url, { waitUntil: 'networkidle', timeout: 60000 });
      await page.evaluate(() => document.fonts.ready);
      // 실제로 그려지는 폭을 layoutWidth에 맞춘다.
      const drawn = await page.evaluate(() => Math.round(document.body.getBoundingClientRect().width));
      if (drawn !== pg.layoutWidth) {
        await page.setViewportSize({ width: pg.layoutWidth + (pg.layoutWidth - drawn), height: pg.height });
        await page.waitForTimeout(500);
        const again = await page.evaluate(() => Math.round(document.body.getBoundingClientRect().width));
        if (again !== pg.layoutWidth) throw new Error(`${pg.url}: 그려지는 폭을 ${pg.layoutWidth}px로 맞추지 못했습니다(${again}px)`);
      }
      // 팝업은 그림이 붙은 뒤 늦게 뜨기도 해서 세 번까지 둘러보며 닫는다.
      await page.waitForTimeout(1500);
      for (let round = 0; round < 3; round++) {
        const list = await markButtons(page, DISMISS);
        if (!list.length) break;
        await clickMarked(page, list);
        notes.push(`${pg.url}: ${list.map(b => `'${b.name}'`).join(', ')} 누름`);
        await page.waitForTimeout(800);
      }
      const pause = await markButtons(page, PAUSE);
      if (pause.length) { await clickMarked(page, pause); notes.push(`${pg.url}: 슬라이드 멈춤`); }
      await page.evaluate(() => window.scrollTo(0, 0));
      const broken = await waitImages(page);
      if (broken) notes.push(`${pg.url}: 화면 안 그림 ${broken}개가 뜨지 않았습니다`);
      await page.waitForTimeout(500);
      if (args['preview-dir']) {
        mkdirSync(args['preview-dir'], { recursive: true });
        await page.screenshot({ path: join(args['preview-dir'], `${pg.shots[0].id}-page.png`) });
      }
      for (const s of pg.shots) {
        const { x, y } = await s.clip(page);
        const clip = { x, y, width: s.w, height: s.h };
        const vp = page.viewportSize();
        if (x < 0 || y < 0 || x + s.w > vp.width || y + s.h > vp.height) throw new Error(`${s.file}: 자를 범위(${JSON.stringify(clip)})가 화면(${vp.width}×${vp.height}) 밖입니다`);
        const left = await leftovers(page, clip);
        if (left.length) throw new Error(`${s.file}: 사진 범위에 닫지 못한 상자가 있습니다 — ${left.join(' / ')}`);
        const path = join(work, s.file);
        await page.screenshot({ path, type: 'jpeg', quality: 85, clip });
        const buf = readFileSync(path);
        const size = jpegSize(buf);
        if (size.w !== s.w || size.h !== s.h) throw new Error(`${s.file}: 크기가 ${size.w}×${size.h}입니다(기대 ${s.w}×${s.h})`);
        if (buf.length < 8000) throw new Error(`${s.file}: 파일이 너무 작습니다(${buf.length}바이트). 빈 화면일 수 있습니다`);
        shots[s.id] = { file: s.file, captured_at: kstIso(), source: pg.url, size: [s.w, s.h], crop: clip, bytes: buf.length };
      }
      await ctx.close();
    }
    // 다섯 장이 모두 성공했을 때만 옮기고 live.json을 고친다.
    mkdirSync(args['out-dir'], { recursive: true });
    for (const s of Object.values(shots)) copyFileSync(join(work, s.file), join(args['out-dir'], s.file));
    const live = readJsonIfExists(args.live) || { schema: 1 };
    live.shots = shots;
    writeJsonAtomic(args.live, live);
  } finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
  }
  console.log(`사진 ${Object.keys(shots).length}장을 썼습니다: ${args['out-dir']}`);
  for (const s of Object.values(shots)) console.log(`  ${s.file} ${s.size.join('×')} ${Math.round(s.bytes / 1024)}KB  ${s.captured_at}  자른 곳 (${s.crop.x},${s.crop.y})`);
  for (const n of notes) console.log(`  알림: ${n}`);
}

main().catch(e => {
  console.error(`실패: ${e.message}`);
  console.error('사진과 live.json은 고치지 않았습니다.');
  process.exit(1);
});
