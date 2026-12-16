// 만든 사이트(hwangchiwoong/)를 헤드리스 브라우저로 띄워 세 언어 × 다섯 쪽을 확인한다. 사이트 파일은 고치지 않는다.
//  - 콘솔 오류, 페이지 오류, 실패한 요청(사진·글꼴·CSS 포함)
//  - 링크: 쪽 사이 링크와 #조각(대상 id가 있는지), 언어 전환 링크(같은 쪽의 다른 언어로 가는지), 사진 src·srcset
//  - 가로 넘침: 문서 폭이 창보다 넓은지, 창 밖으로 나간 요소
//  - 글꼴: @font-face가 모두 불러졌는지. 일본어 쪽은 글자마다 실제로 그린 글꼴을 CDP로 모아
//    Pretendard JP가 아닌 글꼴(서브셋에 빠진 글자를 브라우저가 대신 그린 것)이 있으면 문제로 센다
//  - 404: 없는 주소에 루트 404.html이 나오는지
//  - 화면: --shots 폴더에 전체 화면을 찍는다(눈으로 볼 것)
// 사용(저장소 루트): node tools/check_site.mjs [--widths 1440,1024,768,390] [--langs ko,en,ja] [--pages index,hub] [--shots <폴더>]
// playwright-core는 저장소 node_modules(npm ci) 또는 PLAYWRIGHT_CORE 경로, 브라우저는 CHROME_PATH 또는 Playwright 기본 위치.
// 여러 폭을 띄우니 돌리기 전 free -m 의 available이 3GB 이상인지 본다. 문제가 하나라도 있으면 끝 코드가 1이다.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, extname, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'hwangchiwoong');
const require = createRequire(import.meta.url);
function loadPlaywright() {
  for (const p of [process.env.PLAYWRIGHT_CORE, 'playwright-core', '/home/dev/.scratch/node_modules/playwright-core'].filter(Boolean)) {
    try { return require(p); } catch {}
  }
  throw new Error('playwright-core를 찾지 못했습니다. npm ci 를 하거나 PLAYWRIGHT_CORE에 경로를 주십시오.');
}
const { chromium } = loadPlaywright();
const DEFAULT_EXE = '/home/dev/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';
const exe = process.env.CHROME_PATH || (existsSync(DEFAULT_EXE) ? DEFAULT_EXE : undefined);

const { values: opt } = parseArgs({ options: {
  widths: { type: 'string', default: '1440,1024,768,390' },
  langs: { type: 'string', default: 'ko,en,ja' },
  pages: { type: 'string', default: 'index,hub,works,network,column' },
  shots: { type: 'string', default: '' },
} });
const WIDTHS = opt.widths.split(',').filter(Boolean).map(Number);
const LANGS = opt.langs.split(',').filter(Boolean);
const PAGES = opt.pages.split(',').filter(Boolean).map(p => p + '.html');
const DIR = { ko: '', en: 'en/', ja: 'ja/' };
const SHOTS = opt.shots ? resolve(opt.shots) : '';
if (SHOTS) await mkdir(SHOTS, { recursive: true });

// GitHub Pages처럼 /hwangchiwoong/ 아래에 사이트를 두고, 없는 주소에는 루트 404.html을 404로 돌려준다
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain' };
function fileFor(urlPath) {
  if (!urlPath.startsWith('/hwangchiwoong/')) return null;
  let rel = urlPath.slice('/hwangchiwoong/'.length);
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const f = resolve(SITE, rel);
  return f.startsWith(SITE) && existsSync(f) ? f : null;
}
const server = createServer(async (req, res) => {
  const file = fileFor(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file) {
    res.writeHead(404, { 'content-type': TYPES['.html'] });
    return res.end(await readFile(join(ROOT, '404.html')));
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(await readFile(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const BASE = `${ORIGIN}/hwangchiwoong/`;

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const problems = [];
const note = (where, msg) => problems.push(`${where}: ${msg}`);
const idCache = new Map();

async function idsOf(file) {
  if (!idCache.has(file)) {
    const s = await readFile(file, 'utf-8');
    idCache.set(file, new Set([...s.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])));
  }
  return idCache.get(file);
}

async function checkLink(where, href, pageUrl, ownIds) {
  if (href.startsWith('#')) {   // 같은 쪽 안의 조각은 지금 문서의 id로 본다(404처럼 주소와 파일이 다른 쪽도 있다)
    if (href.length > 1 && ownIds && !ownIds.includes(decodeURIComponent(href.slice(1)))) note(where, `쪽 안에 없는 조각 ${href}`);
    return;
  }
  const u = new URL(href, pageUrl);
  if (u.origin !== ORIGIN) return;
  const file = fileFor(decodeURIComponent(u.pathname));
  if (!file) return note(where, `없는 쪽으로 가는 링크 ${href}`);
  if (u.hash && file.endsWith('.html')) {
    const id = decodeURIComponent(u.hash.slice(1));
    if (!(await idsOf(file)).has(id)) note(where, `대상 쪽에 없는 조각 ${href}`);
  }
}

async function scrollThrough(page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += Math.max(400, innerHeight * 0.8)) {
      scrollTo(0, y);
      await new Promise(r => setTimeout(r, 40));
    }
    scrollTo(0, 0);
  });
  await page.waitForLoadState('networkidle').catch(() => {});
}

// 일본어 쪽: 보이는 글을 가진 요소마다 실제로 그린 글꼴을 모은다
async function platformFonts(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: false });
  const used = new Map();   // 글꼴 이름 → [글자 수, 예시 요소]
  const walk = async (n, inBody, skip) => {
    if (n.nodeName === 'BODY') inBody = true;
    if (['SCRIPT', 'STYLE', 'HEAD', 'NOSCRIPT', 'svg'].includes(n.nodeName)) return;
    const attrs = n.attributes || [];
    for (let i = 0; i < attrs.length; i += 2) if (attrs[i] === 'lang' && attrs[i + 1] !== 'ja') skip = true;
    const hasText = (n.children || []).some(c => c.nodeType === 3 && c.nodeValue.trim());
    if (inBody && !skip && n.nodeType === 1 && hasText) {
      try {
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: n.nodeId });
        for (const f of fonts) {
          const cur = used.get(f.familyName) || [0, ''];
          cur[0] += f.glyphCount;
          if (!cur[1]) cur[1] = `<${n.localName}${n.attributes?.includes('class') ? '.' + n.attributes[n.attributes.indexOf('class') + 1] : ''}>`;
          used.set(f.familyName, cur);
        }
      } catch {}
    }
    for (const c of n.children || []) await walk(c, inBody, skip);
  };
  await walk(root, false, false);
  await cdp.detach();
  return used;
}

async function visit(lang, pageName, width) {
  const where = `${lang}/${pageName}@${width}`;
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const bad = [];
  page.on('console', m => { if (m.type() === 'error') bad.push(`콘솔 오류: ${m.text()}`); });
  page.on('pageerror', e => bad.push(`페이지 오류: ${e.message}`));
  page.on('requestfailed', r => bad.push(`요청 실패: ${r.url()} (${r.failure()?.errorText})`));
  page.on('response', r => { if (r.status() >= 400) bad.push(`HTTP ${r.status()}: ${r.url()}`); });
  const url = BASE + DIR[lang] + pageName;
  await page.goto(url, { waitUntil: 'networkidle' });
  await scrollThrough(page);
  await page.evaluate(() => document.fonts.ready);

  const info = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > vw + 1 || r.left < -1)) {
        const cs = getComputedStyle(el);
        if (cs.position === 'fixed' || el.closest('.sr, .skip')) continue;
        let clipped = false;
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'hidden' || o === 'auto' || o === 'scroll' || o === 'clip') { clipped = true; break; }
        }
        if (!clipped) out.push(`${el.localName}${el.className ? '.' + String(el.className).split(' ').join('.') : ''} [${Math.round(r.left)}–${Math.round(r.right)} / ${vw}] "${(el.textContent || '').trim().slice(0, 30)}"`);
      }
    }
    return {
      scroll: document.documentElement.scrollWidth, vw,
      over: out,
      links: [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')),
      langs: [...document.querySelectorAll('nav.langs a')].map(a => [a.getAttribute('hreflang'), a.href]),
      imgs: [...document.querySelectorAll('img')].map(i => [i.currentSrc || i.src, i.complete && i.naturalWidth > 0]),
      srcsets: [...document.querySelectorAll('source[srcset], img[srcset]')].flatMap(s => s.srcset.split(',').map(x => new URL(x.trim().split(/\s+/)[0], location.href).href)),
      faces: [...document.fonts].map(f => [f.family, f.status]),
      htmlLang: document.documentElement.lang,
      alternates: [...document.querySelectorAll('link[rel=alternate][hreflang]')].map(l => [l.hreflang, l.href]),
      canonical: document.querySelector('link[rel=canonical]')?.href,
      ids: [...document.querySelectorAll('[id]')].map(e => e.id),
    };
  });

  for (const b of [...new Set(bad)]) note(where, b);
  if (info.htmlLang !== lang) note(where, `<html lang="${info.htmlLang}">`);
  if (info.scroll > info.vw) note(where, `가로 넘침: 문서 폭 ${info.scroll}px > 창 ${info.vw}px`);
  for (const o of info.over.slice(0, 8)) note(where, `창 밖으로 나간 요소 ${o}`);
  for (const [src, ok] of info.imgs) if (!ok) note(where, `사진이 그려지지 않음 ${src}`);
  for (const [fam, st] of info.faces) if (st !== 'loaded' && st !== 'unloaded') note(where, `글꼴 ${fam}: ${st}`);
  if (width === WIDTHS[0]) {
    for (const href of new Set(info.links)) await checkLink(where, href, url, info.ids);
    for (const s of new Set(info.srcsets)) await checkLink(where, s, url);
    const want = { ko: BASE + pageName, en: BASE + 'en/' + pageName, ja: BASE + 'ja/' + pageName };
    const norm = h => h.replace(/\/index\.html$/, '/');
    for (const [hl, href] of info.langs) if (norm(href) !== norm(want[hl])) note(where, `언어 전환 ${hl} → ${href}`);
    if (info.langs.length !== 3) note(where, `언어 전환 링크 ${info.langs.length}개`);
    if (info.alternates.length !== 4) note(where, `hreflang 대체 링크 ${info.alternates.length}개(ko·en·ja·x-default 4개여야 함)`);
    if (lang === 'ja') {
      const used = await platformFonts(page);
      for (const [fam, [n, ex]] of used) if (!/Pretendard JP/i.test(fam)) note(where, `일본어 글자 ${n}개를 ${fam}(으)로 그림(서브셋에 빠짐?) 예: ${ex}`);
      const fams = [...used.keys()].join(', ');
      console.log(`  ${where} 그린 글꼴: ${fams}`);
    }
  }
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${lang}-${pageName.replace('.html', '')}-${width}.png`), fullPage: true });
  await ctx.close();
}

for (const lang of LANGS) for (const p of PAGES) for (const w of WIDTHS) await visit(lang, p, w);

// 없는 주소 → 루트 404.html
for (const w of [WIDTHS[0], WIDTHS[WIDTHS.length - 1]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 844 } });
  const page = await ctx.newPage();
  const bad = [];
  page.on('pageerror', e => bad.push(e.message));
  page.on('response', r => { if (r.status() >= 400 && !r.url().includes('/no-such-page')) bad.push(`HTTP ${r.status()}: ${r.url()}`); });
  const res = await page.goto(BASE + 'no-such-page', { waitUntil: 'networkidle' });
  const t = await page.evaluate(() => ({ h1: document.querySelector('h1')?.textContent, sw: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth, links: [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')), ids: [...document.querySelectorAll('[id]')].map(e => e.id) }));
  if (res.status() !== 404) note(`404@${w}`, `상태 ${res.status()}`);
  if (!t.h1) note(`404@${w}`, 'h1 없음');
  if (t.sw > t.vw) note(`404@${w}`, `가로 넘침 ${t.sw} > ${t.vw}`);
  for (const b of bad) note(`404@${w}`, b);
  for (const href of t.links) await checkLink(`404@${w}`, href, BASE, t.ids);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `404-${w}.png`), fullPage: true });
  await ctx.close();
}

await browser.close();
server.close();
const n = LANGS.length * PAGES.length * WIDTHS.length;
if (problems.length) {
  console.log(`문제 ${problems.length}개 (${n}개 화면 + 404)`);
  for (const p of problems) console.log('  ' + p);
  process.exit(1);
}
console.log(`문제 없음: ${LANGS.join('·')} × ${PAGES.length}쪽 × 폭 ${WIDTHS.join('·')} (${n}개 화면) + 404`);
