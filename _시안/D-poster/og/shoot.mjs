// 공유 이미지(og:image)를 쪽·언어마다 한 장씩 찍는다: og/card-{ko,en,ja}-{index,hub,works,network,column}.png (1200×630, 15장).
// 사용(저장소 루트): node _시안/D-poster/og/shoot.mjs   ← python3 _src/build_i18n.py 뒤에 돌린다
// - 틀은 og/og.html.
//   · 첫 화면(index): 이름 카드. 이름과 한 줄 소개뿐이다(_src/build_i18n.py의 PERSON과 같다).
//   · 나머지 쪽: 제목 카드. 세 언어로 빌드된 쪽(hwangchiwoong/[en|ja/]<쪽>.html)의 <title>에서 ' — 이름'을 뗀 글을 그대로 쓴다.
//     그래서 쪽 제목을 고치면 빌드 → 이 스크립트 → tools/port_d.py → 빌드 순서로 다시 돌린다.
// - 일본어는 Pretendard JP(SIL OFL 1.1)로 쓴다. 글꼴 파일은 사이트에 넣지 않고 /tmp/pretendard-jp/ 에 둔다.
//   없으면 jsDelivr에서 v1.3.9를 받아 온다. 다른 곳의 파일을 쓰려면 OG_JP_FONT=<경로>.
// - 이름은 1056px(좌우 여백 72px) 칸을 채우게 글자 크기를 맞추고(최대 360px), 소개는 넘칠 때만 줄여 한 줄에 둔다.
// - 제목은 세 줄 이내·남은 높이 안에서 가장 크게(56~220px) 맞춘다. 낱말 하나가 칸보다 넓으면 그 크기는 쓰지 않는다.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/dev/.scratch/node_modules/playwright-core');
const exe = '/home/dev/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';

const here = dirname(fileURLToPath(import.meta.url));
const site = join(here, '..', '..', '..', 'hwangchiwoong');
const LANGS = { ko: '', en: 'en/', ja: 'ja/' };
const PAGES = ['index', 'hub', 'works', 'network', 'column'];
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

const unescape = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// 빌드된 쪽에서 제목(이름 뺀 것)과 이름을 읽는다
function pageText(lang, pg) {
  const html = readFileSync(join(site, LANGS[lang] + pg + '.html'), 'utf8');
  const title = unescape(html.match(/<title[^>]*>([^<]*)<\/title>/)[1]);
  const name = unescape(html.match(/<meta property="og:site_name" content="([^"]*)">/)[1]);
  const parts = title.split(/\s+[—―]\s+/).filter(t => t !== name);
  if (parts.length !== 1) throw new Error(`${lang}/${pg}: 제목에서 이름을 떼지 못했습니다: ${title}`);
  // 사이트처럼 '88만 건'의 숫자와 단위는 한 줄에 둔다(사이트는 .nw로 묶는다)
  return { headline: parts[0].replace(/(\d[\d,.]*\S*)\s+(건|곳|개|명)/g, '$1\u00a0$2'), name };
}

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
let problems = 0;
for (const lang of Object.keys(LANGS)) {
  for (const pg of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const id = pg === 'index' ? lang : 'page';
    await page.goto(pathToFileURL(join(here, 'og.html')).href + '#' + id, { waitUntil: 'load' });
    await page.addStyleTag({ content: jpFace });
    const text = pg === 'index' ? null : pageText(lang, pg);
    const info = await page.evaluate(async ({ id, lang, text }) => {
      const card = document.getElementById(id);
      if (text) {
        card.lang = lang;
        card.querySelector('.headline').textContent = text.headline;
        card.querySelector('.who').textContent = text.name;
      }
      const ps = [...card.querySelectorAll('p, span')];
      await Promise.all(ps.map(p => {
        const cs = getComputedStyle(p);
        return document.fonts.load(`${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, p.textContent);
      }));
      await document.fonts.ready;
      const room = card.clientWidth - 144;
      const textWidth = p => { const r = document.createRange(); r.selectNodeContents(p); return r.getBoundingClientRect().width; };
      if (!text) {
        // 이름 카드: 이름은 칸 폭을 채우도록 키우거나 줄인다(높이 때문에 360px까지). 소개는 넘칠 때만 줄인다
        for (const p of card.querySelectorAll('p')) {
          const size = parseFloat(getComputedStyle(p).fontSize);
          const w = textWidth(p);
          if (p.classList.contains('name')) p.style.fontSize = Math.floor(Math.min(size * room / w, 360)) + 'px';
          else if (w > room) p.style.fontSize = Math.floor(size * room / w) + 'px';
        }
      } else {
        // 제목 카드: 세 줄 이내, 위 여백 64px을 남긴 높이 안에서 가장 큰 크기. 낱말이 칸을 넘으면 안 된다
        const h = card.querySelector('.headline');
        const foot = card.querySelector('.foot');
        const fits = size => {
          h.style.fontSize = size + 'px';
          const lineH = parseFloat(getComputedStyle(h).lineHeight);
          const lines = Math.round(h.getBoundingClientRect().height / lineH);
          const top = h.getBoundingClientRect().top;
          return lines <= 3 && top >= 64 && h.scrollWidth <= h.clientWidth + 1 && foot.scrollWidth <= foot.clientWidth + 1;
        };
        let lo = 56, hi = 220;
        if (!fits(lo)) return { error: `56px에서도 들어가지 않습니다` };
        while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; }
        fits(lo);
      }
      const r = card.getBoundingClientRect();
      const els = [...card.querySelectorAll('p, .foot')];
      return {
        visible: getComputedStyle(card).display !== 'none' && r.width === 1200,
        inside: els.every(el => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= 630 && b.left >= 0 && b.right <= 1200; }),
        sizes: [...card.querySelectorAll('p')].map(p => `${getComputedStyle(p).fontSize}/${Math.round(textWidth(p))}px`),
        lines: text ? Math.round(card.querySelector('.headline').getBoundingClientRect().height / parseFloat(getComputedStyle(card.querySelector('.headline')).lineHeight)) : null,
        fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),
        failed: [...document.fonts].filter(f => f.status === 'error').map(f => f.family),
      };
    }, { id, lang, text });
    const out = join(here, `card-${lang}-${pg}.png`);
    if (info.error) { problems++; console.log(`경고 ${lang}/${pg}: ${info.error}`); await ctx.close(); continue; }
    await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1200, height: 630 } });
    console.log(`찍음: card-${lang}-${pg}.png (${info.sizes.join(', ')}${info.lines ? `, ${info.lines}줄` : ''}; 글꼴 ${[...new Set(info.fonts)].join(', ')})`);
    if (!info.visible || !info.inside || info.failed.length) { problems++; console.log('  경고:', JSON.stringify(info)); }
    await ctx.close();
  }
}
await browser.close();
console.log(problems ? `문제 ${problems}건` : '문제 없음');
if (problems) process.exit(1);
