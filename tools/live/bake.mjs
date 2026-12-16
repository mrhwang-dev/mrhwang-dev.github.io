#!/usr/bin/env node
// 값 채우기: HTML에서 data-live가 붙은 요소의 글자(와 속성)를 live.json 값으로 바꾼다. JS 없이도 최신 값이 HTML에 들어간다.
// 사용: node tools/live/bake.mjs [--data data/live.json] [--check] <HTML 파일 또는 폴더>...
//       node tools/live/bake.mjs --print-keys      (LIVE-CONTRACT.md의 키 표를 출력)
//   --check  파일을 고치지 않고, 모든 data-live가 채워질 수 있는지만 본다.
// 규칙은 _시안/_자료/LIVE-CONTRACT.md. 모르는 키·없는 값·안에 태그가 든 요소가 하나라도 있으면 아무 파일도 고치지 않고 실패한다.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readJson, formatKey, datetimeAttr, escapeText, escapeAttr, decodeEntities, keysTable, LANGS } from './lib.mjs';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// 주석과 script·style 안은 건너뛰고, 여는 태그만 찾는다(속성 값 안의 '>'도 견딘다).
const TOKEN = /<!--[\s\S]*?-->|<(script|style)\b(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1\s*>|<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;
const ATTR = /([^\s"'>\/=]+)(?:(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const TEMPLATE = /\{([a-z0-9_.]+)(?:\|([a-z-]+))?\}/g;

/** 여는 태그의 속성들: 이름, 값, 값이 놓인 자리(문서 안 오프셋), 따옴표. */
function parseAttrs(src, base) {
  const out = [];
  for (const m of src.matchAll(ATTR)) {
    const name = m[1].toLowerCase();
    const end = base + m.index + m[0].length;
    if (m[2] === undefined) { out.push({ name, value: '', valueStart: null, end }); continue; }
    const quote = m[3] !== undefined ? '"' : m[4] !== undefined ? "'" : '';
    const raw = m[3] ?? m[4] ?? m[5];
    const valueStart = base + m.index + m[1].length + m[2].length + quote.length;
    out.push({ name, value: decodeEntities(raw), valueStart, valueEnd: valueStart + raw.length, quote, end });
  }
  return out;
}

function fill(template, live, lang) {
  let used = false;
  const text = template.replace(TEMPLATE, (_, key, fmt) => {
    used = true;
    return formatKey(live, key, fmt, lang).text;
  });
  if (!used) throw new Error(`틀에 {키}가 없습니다: "${template}"`);
  return text;
}

/** 문서 하나를 채운다. 바뀐 글과 채운 요소 수, 오류 목록을 돌려준다. */
export function bakeHtml(html, live, file = '(html)') {
  const errors = [];
  const edits = []; // [시작, 끝, 새 글]
  const usage = {};
  const docLang = (html.match(/<html\b[^>]*\blang="([a-zA-Z]{2})/i) || [])[1]?.toLowerCase();
  let count = 0;
  for (const m of html.matchAll(TOKEN)) {
    const tag = m[2]?.toLowerCase();
    if (!tag || !m[3] || !/\bdata-live/i.test(m[3])) continue;
    const line = html.slice(0, m.index).split('\n').length;
    const where = `${file}:${line} <${tag}>`;
    try {
      const attrs = parseAttrs(m[3], m.index + 1 + m[2].length);
      const get = n => attrs.find(a => a.name === n);
      const lang = (get('data-live-lang')?.value || docLang || '').toLowerCase();
      if (!LANGS.includes(lang)) throw new Error(`언어를 알 수 없습니다(<html lang> 또는 data-live-lang에 ko·en·ja)`);
      const key = get('data-live')?.value;
      const tpl = get('data-live-tpl')?.value;
      const fmt = get('data-live-format')?.value;
      if (key && tpl) throw new Error('data-live와 data-live-tpl을 함께 쓸 수 없습니다');
      if (fmt && !key) throw new Error('data-live-format은 data-live와 함께 씁니다');
      // 속성 값 바꾸기: 있으면 값 자리만, 없으면 태그 끝에 덧붙인다. 한 요소에서 같은 속성을 두 번 바꾸면 오류.
      const insertAt = m.index + m[0].length - (m[0].endsWith('/>') ? 2 : 1);
      const touched = new Set();
      const setAttr = (name, value) => {
        if (touched.has(name)) throw new Error(`${name} 속성을 두 번 바꾸려 합니다`);
        touched.add(name);
        const a = get(name);
        const v = escapeAttr(value);
        if (!a) edits.push([insertAt, insertAt, ` ${name}="${v}"`]);
        else if (a.valueStart === null) edits.push([a.end, a.end, `="${v}"`]);
        else if (a.quote === '"') edits.push([a.valueStart, a.valueEnd, v]);
        else if (a.quote === "'") edits.push([a.valueStart, a.valueEnd, v.replace(/'/g, '&#39;')]);
        else edits.push([a.valueStart, a.valueEnd, `"${v}"`]);
      };
      // 속성 틀: data-live-attr-content="전국 {hub.universities}개 대학 …"
      for (const a of attrs.filter(x => x.name.startsWith('data-live-attr-'))) {
        const target = a.name.slice('data-live-attr-'.length);
        if (!target || target.startsWith('data-live')) throw new Error(`${a.name}: 바꿀 속성 이름이 잘못됐습니다`);
        setAttr(target, fill(a.value, live, lang));
        for (const k of a.value.matchAll(TEMPLATE)) usage[k[1]] = (usage[k[1]] || 0) + 1;
        count++;
      }
      if (key || tpl) {
        if (VOID.has(tag)) throw new Error(`<${tag}>에는 글자가 없습니다. data-live-attr-속성 틀을 쓰십시오`);
        const start = m.index + m[0].length;
        const close = html.slice(start).search(new RegExp(`</${tag}\\s*>`, 'i'));
        if (close < 0) throw new Error(`</${tag}>를 찾지 못했습니다`);
        const inner = html.slice(start, start + close);
        if (inner.includes('<')) throw new Error(`data-live 요소 안에는 글자만 둘 수 있습니다(태그가 있음: "${inner.trim().slice(0, 40)}")`);
        let text;
        if (key) {
          const r = formatKey(live, key, fmt, lang);
          text = r.text;
          usage[key] = (usage[key] || 0) + 1;
          if (tag === 'time') {
            const dt = datetimeAttr(r.value, r.fmt);
            if (dt) setAttr('datetime', dt);
          }
        } else {
          text = fill(tpl, live, lang);
          for (const k of tpl.matchAll(TEMPLATE)) usage[k[1]] = (usage[k[1]] || 0) + 1;
        }
        edits.push([start, start + close, escapeText(text)]);
        count++;
      }
    } catch (e) {
      errors.push(`${where}: ${e.message}`);
    }
  }
  edits.sort((a, b) => b[0] - a[0]);
  let out = html;
  for (const [s, e, t] of edits) out = out.slice(0, s) + t + out.slice(e);
  return { html: out, count, errors, usage };
}

function listHtml(path, acc = []) {
  const st = statSync(path);
  if (st.isFile()) { if (extname(path) === '.html') acc.push(path); return acc; }
  for (const name of readdirSync(path).sort()) {
    if (name === 'node_modules' || name === '.git') continue;
    listHtml(join(path, name), acc);
  }
  return acc;
}

function main() {
  const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      data: { type: 'string', default: 'data/live.json' },
      check: { type: 'boolean', default: false },
      'print-keys': { type: 'boolean', default: false },
    },
  });
  if (args['print-keys']) { console.log(keysTable()); return; }
  if (!positionals.length) {
    console.error('사용: node tools/live/bake.mjs [--data data/live.json] [--check] <HTML 파일 또는 폴더>...');
    process.exit(2);
  }
  const live = readJson(args.data);
  const files = positionals.flatMap(p => listHtml(p));
  const results = [];
  const errors = [];
  const usage = {};
  for (const f of files) {
    const before = readFileSync(f, 'utf8');
    const r = bakeHtml(before, live, f);
    errors.push(...r.errors);
    for (const [k, n] of Object.entries(r.usage)) usage[k] = (usage[k] || 0) + n;
    if (r.count) results.push({ f, before, after: r.html, count: r.count });
  }
  if (errors.length) {
    console.error(`실패: data-live ${errors.length}곳을 채우지 못했습니다. 아무 파일도 고치지 않았습니다.`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  let changed = 0;
  for (const r of results) {
    if (r.after !== r.before) {
      changed++;
      if (!args.check) writeFileSync(r.f, r.after);
    }
  }
  const total = results.reduce((s, r) => s + r.count, 0);
  console.log(`${args.check ? '검사' : '채움'}: HTML ${files.length}개 중 ${results.length}개에서 data-live ${total}곳, 글이 바뀐 파일 ${changed}개${args.check ? '(고치지 않음)' : ''}`);
  for (const [k, n] of Object.entries(usage).sort()) console.log(`  ${k} ×${n}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
