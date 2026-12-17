// 파비콘 SVG(icon/make_svg.py가 만든 것)에서 PNG와 favicon.ico를 찍는다.
// 사용(저장소 루트): node _시안/D-poster/icon/render.mjs
//   img/icon.svg      ← icon/icon.svg 그대로(브라우저 탭용, 크기와 상관없이 선명)
//   img/icon-96.png   ← icon.svg 96×96 (SVG 파비콘을 못 쓰는 브라우저와 검색 결과용. 48의 배수)
//   img/icon-180.png  ← icon-full.svg 180×180 (iPhone·iPad 홈 화면)
//   icon/favicon.ico  ← icon.svg 16·32·48 (PNG를 담은 ICO. 저장소 루트 /favicon.ico로 들어간다)
// img/는 _시안/D-poster/img/(tools/port_d.py가 사이트로 옮긴다).
import { createRequire } from 'node:module';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/dev/.scratch/node_modules/playwright-core');
const exe = '/home/dev/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';

const here = dirname(fileURLToPath(import.meta.url));
const img = join(here, '..', 'img');
const dataUrl = f => 'data:image/svg+xml;base64,' + readFileSync(join(here, f)).toString('base64');

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
async function png(svgFile, size) {
  const ctx = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${dataUrl(svgFile)}" width="${size}" height="${size}" style="display:block"></body></html>`);
  await page.locator('img').evaluate(el => el.decode());
  const buf = await page.screenshot({ clip: { x: 0, y: 0, width: size, height: size }, omitBackground: true });
  await ctx.close();
  return buf;
}

copyFileSync(join(here, 'icon.svg'), join(img, 'icon.svg'));
writeFileSync(join(img, 'icon-96.png'), await png('icon.svg', 96));
writeFileSync(join(img, 'icon-180.png'), await png('icon-full.svg', 180));

// ICO: 머리 6바이트 + 항목마다 16바이트 + PNG 원본들
const sizes = [16, 32, 48];
const pngs = [];
for (const s of sizes) pngs.push(await png('icon.svg', s));
await browser.close();
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(s, e); head.writeUInt8(s, e + 1);   // 너비·높이(256 미만)
  head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3); // 팔레트 없음
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
writeFileSync(join(here, 'favicon.ico'), Buffer.concat([head, ...pngs]));
console.log('만듦: img/icon.svg, img/icon-96.png, img/icon-180.png, icon/favicon.ico(16·32·48)');
