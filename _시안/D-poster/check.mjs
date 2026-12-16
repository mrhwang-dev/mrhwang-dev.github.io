// 시안 D 보조 확인 도구(사이트 파일 아님). 공용 shot.mjs는 그대로 두고, shot.mjs가 보지 못하는 것만 본다.
//  1) 스크롤해서 loading="lazy" 사진까지 불러온 뒤 전체 화면을 찍는다(shot.mjs는 스크롤하지 않아 먼 사진이 빈칸으로 찍힌다).
//  2) 중간 폭(768·1024·1280)을 찍는다.
//  3) 인쇄(@media print)를 A4 PDF로 저장하고 쪽마다 PNG로 바꾼 뒤 한 장에 모은다.
//  4) 404.html을 /hwangchiwoong/ 아래에 둔 것처럼 띄워(절대 경로) 찍는다.
// 사용(저장소 루트): node _시안/D-poster/check.mjs [--pages index,hub,works,network,column] [--widths 1440,390,768,1024,1280] [--no-print] [--no-404] [--out <폴더>]
// 결과: 모든 화면은 --out(기본 /tmp/d-poster-check, 저장소 밖)에 둔다. 저장소에는 404 두 장과 인쇄 모음만
//       shots/404-desktop.png, shots/404-mobile.png, shots/print-<쪽>.png 로 남긴다. 찍기 전 free -m 의 available이 3GB 이상인지 본다.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, readdir, writeFile, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/dev/.scratch/node_modules/playwright-core');
const exe = '/home/dev/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';

const here = dirname(fileURLToPath(import.meta.url));
const { values: opt } = parseArgs({ options: {
  pages: { type: 'string', default: 'index,hub,works,network,column' },
  widths: { type: 'string', default: '1440,390,768,1024,1280' },
  'no-print': { type: 'boolean', default: false },
  'no-404': { type: 'boolean', default: false },
  out: { type: 'string', default: '/tmp/d-poster-check' },
} });
const pages = opt.pages.split(',').filter(Boolean);
const widths = opt.widths.split(',').filter(Boolean).map(Number);
const out = resolve(opt.out);
const keep = join(here, 'shots');
await mkdir(join(out, 'print'), { recursive: true });

// GitHub Pages처럼 /hwangchiwoong/ 아래에 시안 폴더를 두고, 없는 주소에는 404.html을 404로 돌려준다
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = null;
  if (path.startsWith('/hwangchiwoong/')) {
    const rel = path.slice('/hwangchiwoong/'.length) || 'index.html';
    const f = resolve(here, rel.endsWith('/') ? rel + 'index.html' : rel);
    if (f.startsWith(here) && existsSync(f)) file = f;
  }
  if (!file) {
    res.writeHead(404, { 'content-type': TYPES['.html'] });
    return res.end(await readFile(join(here, '404.html')));
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(await readFile(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/hwangchiwoong/`;

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
let problems = 0;

async function open(url, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const failed = [];
  page.on('requestfailed', r => failed.push(r.url()));
  page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/does-not-exist')) failed.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', e => failed.push('JS 오류: ' + e.message));
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  // 끝까지 내려가며 lazy 사진을 깨운 뒤 다 받을 때까지 기다린다
  await page.evaluate(async () => {
    const step = innerHeight * 0.8;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); }
    await Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
    scrollTo(0, 0);
  });
  await page.waitForTimeout(200);
  return { ctx, page, failed };
}

async function report(page, label, failed) {
  const r = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const over = [];
    for (const el of document.querySelectorAll('body *')) {
      const b = el.getBoundingClientRect();
      if (b.width > 0 && (b.right > w + 1 || b.left < -1) && !el.closest('.sr, .skip, [aria-hidden="true"]')) over.push(el.tagName.toLowerCase() + '.' + el.className);
      if (over.length >= 5) break;
    }
    const empty = [...document.images].filter(i => !(i.complete && i.naturalWidth > 0)).map(i => i.getAttribute('src'));
    const badFonts = [...document.fonts].filter(f => f.status === 'error').map(f => f.family);
    return { over, empty, badFonts, scrollW: document.documentElement.scrollWidth, w };
  });
  const msgs = [];
  if (r.scrollW > r.w || r.over.length) msgs.push(`가로 넘침 ${r.scrollW}>${r.w} ${r.over.join(', ')}`);
  if (r.empty.length) msgs.push(`비어 있는 사진 ${r.empty.join(', ')}`);
  if (r.badFonts.length) msgs.push(`글꼴 실패 ${r.badFonts.join(', ')}`);
  if (failed.length) msgs.push(`자원 실패 ${failed.join(' | ')}`);
  if (msgs.length) { problems++; console.log(`  경고 ${label}: ${msgs.join(' / ')}`); }
}

for (const p of pages) {
  for (const w of widths) {
    const { ctx, page, failed } = await open(base + p + '.html', w);
    await report(page, `${p} ${w}px`, failed);
    await page.screenshot({ path: join(out, `${p}-${w}.png`), fullPage: true });
    await ctx.close();
  }
  console.log(`찍음: ${p} × ${widths.join('·')}px`);
}

if (!opt['no-404']) {
  for (const w of [1440, 390]) {
    const { ctx, page, failed } = await open(base + 'does-not-exist', w);
    await report(page, `404 ${w}px`, failed);
    await page.screenshot({ path: join(out, `404-${w}.png`), fullPage: true });
    await copyFile(join(out, `404-${w}.png`), join(keep, `404-${w > 600 ? 'desktop' : 'mobile'}.png`));
    await ctx.close();
  }
  console.log('찍음: 404 × 1440·390px (없는 주소로 열어 확인)');
}

if (!opt['no-print']) {
  const sheets = [];
  for (const p of [...pages, ...(opt['no-404'] ? [] : ['404'])]) {
    const { ctx, page } = await open(base + (p === '404' ? 'does-not-exist' : p + '.html'), 1280);
    await page.emulateMedia({ media: 'print' });
    const pdf = join(out, 'print', `${p}.pdf`);
    await page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
    await ctx.close();
    const n = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [pdf]).toString())[1]);
    execFileSync('pdftoppm', ['-r', '42', '-png', pdf, join(out, 'print', p)]);
    sheets.push({ p, n });
    console.log(`인쇄: ${p} ${n}쪽`);
  }
  // 쪽 PNG를 한 장에 모은다(쪽 나눔·잘림을 한눈에 보려고)
  const files = (await readdir(join(out, 'print'))).filter(f => f.endsWith('.png')).sort();
  for (const { p } of sheets) {
    const mine = files.filter(f => f.startsWith(p + '-'));
    const html = `<!doctype html><body style="margin:0;background:#888;display:flex;flex-wrap:wrap;gap:8px;padding:8px;width:1600px">${mine.map(f => `<img src="${f}" style="width:250px;background:#fff">`).join('')}</body>`;
    await writeFile(join(out, 'print', `_sheet-${p}.html`), html);
    const ctx = await browser.newContext({ viewport: { width: 1616, height: 400 } });
    const page = await ctx.newPage();
    await page.goto('file://' + join(out, 'print', `_sheet-${p}.html`), { waitUntil: 'load' });
    await page.screenshot({ path: join(out, `print-${p}.png`), fullPage: true });
    await copyFile(join(out, `print-${p}.png`), join(keep, `print-${p}.png`));
    await ctx.close();
  }
}

await browser.close();
server.close();
console.log(`화면: ${out}`);
console.log(problems ? `문제 ${problems}건` : '문제 없음');
