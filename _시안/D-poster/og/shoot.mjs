// 공유 이미지(og:image) 세 장을 찍는다: og/og-ko.png, og/og-en.png, og/og-ja.png (1200×630).
// 사용(저장소 루트): node _시안/D-poster/og/shoot.mjs
// - 틀은 og/og.html. 들어가는 글은 이름과 한 줄 소개뿐이다(_src/build_i18n.py의 PERSON과 같다).
// - 일본어는 Pretendard JP(SIL OFL 1.1)로 쓴다. 글꼴 파일은 사이트에 넣지 않고 /tmp/pretendard-jp/ 에 둔다.
//   없으면 jsDelivr에서 v1.3.9를 받아 온다. 다른 곳의 파일을 쓰려면 OG_JP_FONT=<경로>.
// - 이름은 1056px(좌우 여백 72px) 칸을 채우게 글자 크기를 맞추고(최대 360px), 소개는 넘칠 때만 줄여 한 줄에 둔다.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/dev/.scratch/node_modules/playwright-core');
const exe = '/home/dev/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';

const here = dirname(fileURLToPath(import.meta.url));
const JP_URL = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard-jp/dist/web/variable/woff2/PretendardJPVariable.woff2';
const jpPath = process.env.OG_JP_FONT || '/tmp/pretendard-jp/PretendardJPVariable.woff2';

if (!existsSync(jpPath)) {
  console.log(`일본어 글꼴이 없어 받습니다: ${JP_URL}`);
  const res = await fetch(JP_URL);
  if (!res.ok) throw new Error(`글꼴을 받지 못했습니다: HTTP ${res.status}`);
  mkdirSync(dirname(jpPath), { recursive: true });
  writeFileSync(jpPath, Buffer.from(await res.arrayBuffer()));
}
const jpFace = `@font-face{font-family:'Pretendard JP';src:url(data:font/woff2;base64,${readFileSync(jpPath).toString('base64')}) format('woff2');font-weight:45 920;}`;

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
let problems = 0;
for (const lang of ['ko', 'en', 'ja']) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(join(here, 'og.html')).href + '#' + lang, { waitUntil: 'load' });
  await page.addStyleTag({ content: jpFace });
  await page.evaluate(async lang => {
    const card = document.getElementById(lang);
    await Promise.all([...card.querySelectorAll('p')].map(p => {
      const cs = getComputedStyle(p);
      return document.fonts.load(`${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, p.textContent);
    }));
    await document.fonts.ready;
    const room = card.clientWidth - 144;
    const textWidth = p => { const r = document.createRange(); r.selectNodeContents(p); return r.getBoundingClientRect().width; };
    // 이름은 칸 폭을 채우도록 키우거나 줄인다(높이 때문에 360px까지). 소개는 넘칠 때만 줄인다
    for (const p of card.querySelectorAll('p')) {
      const size = parseFloat(getComputedStyle(p).fontSize);
      const w = textWidth(p);
      if (p.classList.contains('name')) p.style.fontSize = Math.floor(Math.min(size * room / w, 360)) + 'px';
      else if (w > room) p.style.fontSize = Math.floor(size * room / w) + 'px';
    }
  }, lang);
  const info = await page.evaluate(lang => {
    const card = document.getElementById(lang);
    const r = card.getBoundingClientRect();
    return {
      visible: getComputedStyle(card).display !== 'none' && r.width === 1200,
      sizes: [...card.querySelectorAll('p')].map(p => { const r = document.createRange(); r.selectNodeContents(p); return `${getComputedStyle(p).fontSize}/${Math.round(r.getBoundingClientRect().width)}px`; }),
      fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),
      failed: [...document.fonts].filter(f => f.status === 'error').map(f => f.family),
    };
  }, lang);
  const out = join(here, `og-${lang}.png`);
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  console.log(`찍음: ${out} (이름·소개 ${info.sizes.join(', ')}; 글꼴 ${[...new Set(info.fonts)].join(', ')})`);
  if (!info.visible || info.failed.length) { problems++; console.log('  경고:', JSON.stringify(info)); }
  await ctx.close();
}
await browser.close();
console.log(problems ? `문제 ${problems}건` : '문제 없음');
