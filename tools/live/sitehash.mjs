#!/usr/bin/env node
// 사이트 묶음의 해시: 보이는 파일이 지난 배포와 같으면 배포를 건너뛰려고 쓴다.
// 사용: node tools/live/sitehash.mjs --dir _site [--published <배포된 해시>] [--force]
// data/live.json(읽은 시각이 매번 바뀜)과 data/site.sha256은 셈에서 뺀다. 결과 해시를 <dir>/data/site.sha256에 쓰고,
// GITHUB_OUTPUT에 changed=true|false를 남긴다.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, mkdirSync, appendFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';

const SKIP = new Set(['data/live.json', 'data/site.sha256']);

export function siteHash(dir) {
  const files = [];
  const walk = d => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(dir);
  const h = createHash('sha256');
  for (const f of files) {
    const rel = relative(dir, f).split(sep).join('/');
    if (SKIP.has(rel)) continue;
    h.update(rel + '\0');
    h.update(createHash('sha256').update(readFileSync(f)).digest());
  }
  return h.digest('hex');
}

if (process.argv[1]?.endsWith('sitehash.mjs')) {
  const { values: a } = parseArgs({ options: { dir: { type: 'string', default: '_site' }, published: { type: 'string', default: '' }, force: { type: 'boolean', default: false } } });
  const hash = siteHash(a.dir);
  mkdirSync(join(a.dir, 'data'), { recursive: true });
  writeFileSync(join(a.dir, 'data', 'site.sha256'), hash + '\n');
  const changed = a.force || hash !== a.published.trim();
  console.log(`사이트 해시 ${hash.slice(0, 12)}… / 배포된 해시 ${a.published.trim().slice(0, 12) || '(없음)'}… → ${changed ? '배포함' : '같아서 배포하지 않음'}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nhash=${hash}\n`);
}
