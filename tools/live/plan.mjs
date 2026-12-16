#!/usr/bin/env node
// CI 준비: 지금 배포된 사이트에서 이전 live.json과 갈무리를 가져오고, 이번 실행에서 갈무리를 새로 찍을지 정한다.
// 사용: node tools/live/plan.mjs --site-url https://mrhwang-dev.github.io --img-path hwangchiwoong/img \
//         --img-dir _site/hwangchiwoong/img --live data/live.json --prev-out <파일> [--force-capture]
// 결과(GITHUB_OUTPUT가 있으면 거기에도): capture=true|false, prev=<이전 live.json 경로 또는 빈칸>, published_hash=<배포된 사이트 해시>
// 갈무리는 하루 한 번: 마지막 갈무리의 한국 날짜가 오늘보다 앞이고 지금이 06시(한국 시간) 이후면 찍는다.
// 배포된 사진을 받지 못하거나 크기가 다르면 그냥 새로 찍는다(옛 사진에 새 날짜가 붙지 않게).
import { writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { kstIso, kstDate, readJsonIfExists, writeJsonAtomic, jpegSize } from './lib.mjs';

export const SHOT_IDS = ['hub_home', 'hub_home_m', 'hub_issues', 'hub_issues_m', 'net_home'];

/** 갈무리를 새로 찍어야 하는지와 그 이유. now는 Date. */
export function captureDue(shots, now, force = false) {
  if (force) return { due: true, why: '수동 실행에서 갈무리를 골랐습니다' };
  const missing = SHOT_IDS.filter(id => !shots?.[id]?.captured_at);
  if (missing.length) return { due: true, why: `배포된 갈무리 기록이 없습니다(${missing.join(', ')})` };
  const oldest = SHOT_IDS.map(id => shots[id].captured_at).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  const today = kstDate(now);
  const hour = +kstIso(now).slice(11, 13);
  if (kstDate(new Date(oldest)) < today && hour >= 6) return { due: true, why: `마지막 갈무리(${oldest})가 오늘 이전입니다` };
  return { due: false, why: `마지막 갈무리 ${oldest}` };
}

async function get(url, as = 'text') {
  const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { signal: AbortSignal.timeout(30000), headers: { 'cache-control': 'no-cache' } });
  if (res.status !== 200) throw new Error(`${url} 응답 ${res.status}`);
  return as === 'buffer' ? Buffer.from(await res.arrayBuffer()) : res.text();
}

async function main() {
  const { values: a } = parseArgs({
    options: {
      'site-url': { type: 'string', default: 'https://mrhwang-dev.github.io' },
      'img-path': { type: 'string', default: 'hwangchiwoong/img' },
      'img-dir': { type: 'string' },
      live: { type: 'string', default: 'data/live.json' },
      'prev-out': { type: 'string' },
      'force-capture': { type: 'boolean', default: false },
    },
  });
  if (!a['img-dir'] || !a['prev-out']) throw new Error('--img-dir와 --prev-out이 필요합니다');
  const out = {};
  let published = null;
  try {
    published = JSON.parse(await get(`${a['site-url']}/data/live.json`));
    writeFileSync(a['prev-out'], JSON.stringify(published, null, 2));
    out.prev = a['prev-out'];
    console.log(`배포된 live.json을 받았습니다(만든 시각 ${published.generated_at}).`);
  } catch (e) {
    out.prev = '';
    console.log(`배포된 live.json을 받지 못했습니다: ${e.message}. 저장소의 data/live.json을 이전 값으로 씁니다.`);
  }
  try {
    out.published_hash = (await get(`${a['site-url']}/data/site.sha256`)).trim();
  } catch {
    out.published_hash = '';
  }

  let plan = captureDue(published?.shots, new Date(), a['force-capture']);
  // 찍지 않는 날은 배포된 사진을 그대로 가져와 다시 싣는다. 하나라도 받지 못하면 새로 찍는다.
  if (!plan.due) {
    try {
      mkdirSync(a['img-dir'], { recursive: true });
      for (const id of SHOT_IDS) {
        const s = published.shots[id];
        const buf = await get(`${a['site-url']}/${a['img-path']}/${s.file}`, 'buffer');
        const size = jpegSize(buf);
        if (size.w !== s.size[0] || size.h !== s.size[1]) throw new Error(`${s.file} 크기가 기록과 다릅니다`);
        writeFileSync(join(a['img-dir'], s.file), buf);
      }
    } catch (e) {
      plan = { due: true, why: `배포된 사진을 가져오지 못했습니다: ${e.message}` };
    }
  }
  // live.json의 shots는 이번에 실제로 쓰는 사진의 기록만 남긴다. 새로 찍으면 capture.mjs가 채운다.
  const live = readJsonIfExists(a.live) || { schema: 1 };
  if (plan.due) delete live.shots;
  else live.shots = published.shots;
  writeJsonAtomic(a.live, live);

  out.capture = String(plan.due);
  console.log(`갈무리: ${plan.due ? '새로 찍음' : '배포된 사진을 다시 씀'} — ${plan.why}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(out).map(([k, v]) => `${k}=${v}\n`).join(''));
  else console.log(out);
}

if (process.argv[1]?.endsWith('plan.mjs')) main().catch(e => { console.error(`실패: ${e.message}`); process.exit(1); });
