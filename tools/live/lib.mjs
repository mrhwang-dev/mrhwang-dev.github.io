// 자동 갱신 장치 공용 모듈: 한국 시간, live.json 읽기·쓰기, 키 목록(계약), 표기 규칙.
// 키 목록(KEYS)이 _시안/_자료/LIVE-CONTRACT.md의 표와 같아야 한다(test.mjs가 확인한다).
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const KST_OFFSET_MIN = 9 * 60;

/** Date → '2026-12-16T12:41:05+09:00' (한국 시간, 초까지). */
export function kstIso(date = new Date()) {
  const d = new Date(date.getTime() + KST_OFFSET_MIN * 60000);
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+09:00`;
}

/** 'YYYY-MM-DD'(날짜만) 또는 시각 문자열 → 한국 시간 기준의 칸들. 날짜만 있는 값은 이미 한국 날짜로 본다. */
export function kstParts(value) {
  if (typeof value !== 'string') throw new Error(`날짜 값이 문자열이 아닙니다: ${JSON.stringify(value)}`);
  let m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
    return { y, mo, d, hh: null, mi: null, wd, dateOnly: true };
  }
  const t = Date.parse(value);
  if (!Number.isFinite(t)) throw new Error(`날짜로 읽을 수 없는 값입니다: ${value}`);
  const k = new Date(t + KST_OFFSET_MIN * 60000);
  return { y: k.getUTCFullYear(), mo: k.getUTCMonth() + 1, d: k.getUTCDate(), hh: k.getUTCHours(), mi: k.getUTCMinutes(), wd: k.getUTCDay(), dateOnly: false };
}

export const kstDate = (date = new Date()) => kstIso(date).slice(0, 10);

// ── live.json ──────────────────────────────────────────────

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** 임시 파일에 쓴 뒤 이름을 바꿔, 중간에 끊겨도 반쯤 쓴 파일이 남지 않게 한다. */
export function writeJsonAtomic(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  renameSync(tmp, path);
}

export function readJsonIfExists(path) {
  return path && existsSync(path) ? readJson(path) : null;
}

// ── 표기 ───────────────────────────────────────────────────

const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const KO_DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const JA_DAYS = ['日', '月', '火', '水', '木', '金', '土'];
const p2 = n => String(n).padStart(2, '0');
const comma = n => n.toLocaleString('en-US');

export const LANGS = ['ko', 'en', 'ja'];

/** 표기 이름 → (값, 언어) → 글자. 값의 종류가 맞지 않으면 오류를 던진다. */
export const FORMATS = {
  number: (v) => { assertInt(v); return comma(v); },
  // 만 단위 어림수는 내림이다. '88만 건'은 '적어도 88만 건'이라는 뜻이 되게 한다(반올림하면 부풀 수 있다).
  man: (v, lang) => {
    assertInt(v);
    const k = Math.floor(v / 10000);
    if (lang === 'en') return comma(k * 10000);
    return lang === 'ja' ? `${k}万` : `${k}만`;
  },
  date: (v, lang) => {
    const t = kstParts(v);
    if (lang === 'en') return `${EN_MONTHS[t.mo - 1]} ${t.d}, ${t.y}`;
    return lang === 'ja' ? `${t.y}年${t.mo}月${t.d}日` : `${t.y}년 ${t.mo}월 ${t.d}일`;
  },
  'date-dot': (v) => { const t = kstParts(v); return `${t.y}.${p2(t.mo)}.${p2(t.d)}`; },
  'date-weekday': (v, lang) => {
    const t = kstParts(v);
    if (lang === 'en') return `${EN_DAYS[t.wd]}, ${EN_MONTHS[t.mo - 1]} ${t.d}, ${t.y}`;
    if (lang === 'ja') return `${t.y}年${t.mo}月${t.d}日（${JA_DAYS[t.wd]}）`;
    return `${t.y}년 ${t.mo}월 ${t.d}일 ${KO_DAYS[t.wd]}요일`;
  },
  month: (v, lang) => {
    const t = kstParts(v);
    if (lang === 'en') return `${EN_MONTHS[t.mo - 1]} ${t.y}`;
    return lang === 'ja' ? `${t.y}年${t.mo}月` : `${t.y}년 ${t.mo}월`;
  },
  'month-dot': (v) => { const t = kstParts(v); return `${t.y}.${p2(t.mo)}`; },
  datetime: (v, lang) => {
    const t = needTime(v);
    const hm = `${p2(t.hh)}:${p2(t.mi)}`;
    if (lang === 'en') return `${EN_MONTHS[t.mo - 1]} ${t.d}, ${t.y}, ${hm} KST`;
    return lang === 'ja' ? `${t.y}年${t.mo}月${t.d}日 ${hm}` : `${t.y}년 ${t.mo}월 ${t.d}일 ${hm}`;
  },
  'datetime-dot': (v) => { const t = needTime(v); return `${t.y}.${p2(t.mo)}.${p2(t.d)} ${p2(t.hh)}:${p2(t.mi)}`; },
  time: (v) => { const t = needTime(v); return `${p2(t.hh)}:${p2(t.mi)}`; },
  quarter: (v, lang) => {
    if (!v || !Number.isInteger(v.year) || ![1, 2, 3, 4].includes(v.quarter)) throw new Error(`분기 값이 아닙니다: ${JSON.stringify(v)}`);
    if (lang === 'en') return `Q${v.quarter} ${v.year}`;
    return lang === 'ja' ? `${v.year}年第${v.quarter}四半期` : `${v.year}년 ${v.quarter}분기`;
  },
  // 평균 처리 일수: 허브 화면의 '하루 안'(1일 미만)·'N일'·'처리한 요청 없음'을 언어별로 옮긴다.
  avg: (v, lang) => {
    if (!v || typeof v !== 'object') throw new Error(`평균 처리 일수 값이 아닙니다: ${JSON.stringify(v)}`);
    if (v.none) return { ko: '처리한 요청 없음', en: 'no requests handled', ja: '処理済みの要請なし' }[lang];
    if (v.under_one_day) return { ko: '하루 안', en: 'within a day', ja: '1日以内' }[lang];
    if (typeof v.days !== 'number' || !(v.days >= 1)) throw new Error(`평균 처리 일수 값이 아닙니다: ${JSON.stringify(v)}`);
    const n = v.days.toLocaleString('en-US');
    if (lang === 'en') return `${n} ${v.days === 1 ? 'day' : 'days'}`;
    return lang === 'ja' ? `${n}日` : `${n}일`;
  },
};

function assertInt(v) {
  if (!Number.isInteger(v) || v < 0) throw new Error(`0 이상의 정수가 아닙니다: ${JSON.stringify(v)}`);
}
function needTime(v) {
  const t = kstParts(v);
  if (t.dateOnly) throw new Error(`시각이 없는 날짜에 시각 표기를 썼습니다: ${v}`);
  return t;
}

/** <time datetime>에 넣을 값. 표기의 정밀도에 맞춘다(날짜 표기면 날짜만). 시각이 아닌 값이면 null. */
export function datetimeAttr(value, format) {
  if (!['date', 'date-dot', 'date-weekday', 'month', 'month-dot', 'datetime', 'datetime-dot', 'time'].includes(format)) return null;
  const t = kstParts(value);
  const day = `${t.y}-${p2(t.mo)}-${p2(t.d)}`;
  if (format.startsWith('month')) return `${t.y}-${p2(t.mo)}`;
  if (format.startsWith('date') && !format.startsWith('datetime')) return day;
  return `${day}T${p2(t.hh)}:${p2(t.mi)}+09:00`;
}

// ── 키 목록(계약) ─────────────────────────────────────────
// type: 값의 종류. count=정수, time=시각, day=날짜(YYYY-MM-DD), quarter, avg.
// formats: 이 키에 쓸 수 있는 표기(맨 앞이 기본값).

const COUNT = ['number', 'man'];
const TIME = ['date', 'date-dot', 'date-weekday', 'month', 'month-dot', 'datetime', 'datetime-dot', 'time'];
const DAY = ['date', 'date-dot', 'date-weekday', 'month', 'month-dot'];

/** 고정 키. 분기 키(hub.q.*, hub.q_YYYY_Q.*)는 QUARTER_FIELDS로 따로 만든다. */
export const KEYS = {
  'hub.articles': { type: 'count', formats: COUNT, path: ['hub', 'articles'], desc: '허브가 모은 기사 수(바닥글 "기사 N건")' },
  'hub.articles_man': { type: 'count', formats: ['man', 'number'], path: ['hub', 'articles'], desc: '같은 값의 만 단위 어림수(내림). ko "88만", ja "88万", en "880,000"' },
  'hub.articles_ko': { type: 'count', formats: COUNT, path: ['hub', 'articles_ko'], desc: '국문 기사 수(/articles 화면 "국문 N건"). 바닥글 기사 수와 다른 값' },
  'hub.universities': { type: 'count', formats: ['number'], path: ['hub', 'universities'], desc: '기사가 있는 대학 수(바닥글 "대학 N곳")' },
  'hub.outlets': { type: 'count', formats: ['number'], path: ['hub', 'outlets'], desc: '기사가 있는 언론 수(바닥글 "언론 N곳")' },
  'hub.read_at': { type: 'time', formats: TIME, path: ['hub', 'articles', 'read_at'], desc: '위 숫자들을 읽은 시각. "…기준" 날짜에 쓴다' },
  'hub.collected_at': { type: 'time', formats: ['datetime', ...TIME.filter(f => f !== 'datetime')], path: ['hub', 'collected_at'], desc: '허브의 마지막 수집 시각(바닥글 "마지막 수집")' },
  'hub.stopped_outlets': { type: 'count', formats: ['number'], path: ['hub', 'stopped_outlets'], desc: '수집을 멈춘 언론 수(투명성 보고서)' },
  'hub.recent30_articles': { type: 'count', formats: ['number'], path: ['hub', 'recent30', 'articles'], desc: '최근 30일 기사 수(투명성 보고서)' },
  'hub.recent30_universities': { type: 'count', formats: ['number'], path: ['hub', 'recent30', 'universities'], desc: '최근 30일 기사를 낸 대학 수' },
  'hub.recent30_outlets': { type: 'count', formats: ['number'], path: ['hub', 'recent30', 'outlets'], desc: '최근 30일 기사를 낸 언론 수' },
  'hub.recent30_from': { type: 'day', formats: DAY, path: ['hub', 'recent30', 'from'], desc: '최근 30일 집계 시작일' },
  'hub.recent30_to': { type: 'day', formats: DAY, path: ['hub', 'recent30', 'to'], desc: '최근 30일 집계 끝날' },
  'net.activities': { type: 'count', formats: ['number'], path: ['net', 'activities'], desc: '대언넷 홈페이지 활동 기록 수(홈 "전체 N건 보기")' },
  'net.read_at': { type: 'time', formats: TIME, path: ['net', 'activities', 'read_at'], desc: '대언넷 값을 읽은 시각' },
  'shots.captured_at': { type: 'time', formats: TIME, path: null, desc: '갈무리 다섯 장 가운데 가장 이른 촬영 시각(한 번에 찍으므로 보통 같다)' },
  'shots.hub_home.captured_at': { type: 'time', formats: TIME, path: ['shots', 'hub_home', 'captured_at'], desc: 'hub-home.jpg 촬영 시각' },
  'shots.hub_home_m.captured_at': { type: 'time', formats: TIME, path: ['shots', 'hub_home_m', 'captured_at'], desc: 'hub-home-m.jpg 촬영 시각' },
  'shots.hub_issues.captured_at': { type: 'time', formats: TIME, path: ['shots', 'hub_issues', 'captured_at'], desc: 'hub-issues.jpg 촬영 시각' },
  'shots.hub_issues_m.captured_at': { type: 'time', formats: TIME, path: ['shots', 'hub_issues_m', 'captured_at'], desc: 'hub-issues-m.jpg 촬영 시각' },
  'shots.net_home.captured_at': { type: 'time', formats: TIME, path: ['shots', 'net_home', 'captured_at'], desc: 'net-home.jpg 촬영 시각' },
  'site.updated_at': { type: 'time', formats: ['date', ...TIME.filter(f => f !== 'date')], path: ['generated_at'], desc: '수치를 마지막으로 읽은 시각(live.json을 만든 시각). 비상용 --reuse로 배포하면 그때 읽은 시각이 그대로 남는다' },
};

/** 분기 칸. hub.q.<칸>은 가장 최근 분기, hub.q_2026_4.<칸>은 그 분기로 고정. */
export const QUARTER_FIELDS = {
  label: { type: 'quarter', formats: ['quarter'], desc: '분기 이름. ko "2026년 4분기", en "Q4 2026", ja "2026年第4四半期"' },
  corrections: { type: 'count', formats: ['number'], desc: '기사 정보 정정 요청 건수' },
  byline: { type: 'count', formats: ['number'], desc: '작성자 표기 정정·이름 가리기 요청 건수' },
  exclusions: { type: 'count', formats: ['number'], desc: '수집·공개 제외 요청 건수' },
  processed: { type: 'count', formats: ['number'], desc: '처리한 요청 건수' },
  avg: { type: 'avg', formats: ['avg'], desc: '평균 처리 일수. ko "하루 안"/"N일"/"처리한 요청 없음"' },
  from: { type: 'day', formats: DAY, desc: '집계 시작일' },
  to: { type: 'day', formats: DAY, desc: '집계 끝날(진행 중이면 읽은 날)' },
};

const QUARTER_KEY = /^hub\.q(?:_(\d{4})_([1-4]))?\.([a-z_]+)$/;

/** live.json 안의 '읽은 값' 묶음({value, source, read_at})이면 value를 꺼낸다. */
const unwrap = x => (x && typeof x === 'object' && 'value' in x && 'source' in x ? x.value : x);

/** 경로를 따라간다. 묶음에 없는 칸이면 묶음의 value 안에서 찾는다(['hub','recent30','articles'] → recent30.value.articles). */
function walk(obj, path) {
  let cur = obj;
  for (const seg of path) {
    if (cur == null || typeof cur !== 'object') return undefined;
    if (seg in cur) cur = cur[seg];
    else {
      const inner = unwrap(cur);
      cur = inner && typeof inner === 'object' ? inner[seg] : undefined;
    }
  }
  return unwrap(cur);
}

/** 키 → { value, spec }. 모르는 키나 값이 없는 키면 오류. */
export function resolveKey(live, key) {
  const q = key.match(QUARTER_KEY);
  if (q) {
    const [, year, quarter, field] = q;
    const spec = QUARTER_FIELDS[field];
    if (!spec) throw new Error(`모르는 분기 칸입니다: ${key} (쓸 수 있는 칸: ${Object.keys(QUARTER_FIELDS).join(', ')})`);
    const list = unwrap(live?.hub?.quarters);
    if (!Array.isArray(list) || !list.length) throw new Error(`live.json에 분기 집계가 없습니다: ${key}`);
    const item = year ? list.find(x => x.year === +year && x.quarter === +quarter) : list[0];
    if (!item) throw new Error(`live.json에 ${year}년 ${quarter}분기 집계가 없습니다: ${key}`);
    const value = field === 'label' ? { year: item.year, quarter: item.quarter } : item[field];
    if (value === undefined || value === null) throw new Error(`값이 없습니다: ${key}`);
    return { value, spec };
  }
  const spec = KEYS[key];
  if (!spec) throw new Error(`모르는 키입니다: ${key} (LIVE-CONTRACT.md의 키 목록을 보십시오)`);
  let value;
  if (key === 'shots.captured_at') {
    const shots = live?.shots && Object.values(live.shots);
    if (!shots?.length) throw new Error('live.json에 갈무리 기록(shots)이 없습니다');
    value = shots.map(s => s.captured_at).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  } else value = walk(live, spec.path);
  if (value === undefined || value === null) throw new Error(`live.json에 값이 없습니다: ${key}`);
  return { value, spec };
}

/** 키와 표기(생략하면 기본값)로 글자를 만든다. */
export function formatKey(live, key, format, lang) {
  if (!LANGS.includes(lang)) throw new Error(`지원하지 않는 언어입니다: ${lang} (ko, en, ja)`);
  const { value, spec } = resolveKey(live, key);
  const fmt = format || spec.formats[0];
  if (!spec.formats.includes(fmt)) throw new Error(`${key}에는 '${fmt}' 표기를 쓸 수 없습니다 (쓸 수 있는 표기: ${spec.formats.join(', ')})`);
  return { text: FORMATS[fmt](value, lang), value, fmt };
}

/** LIVE-CONTRACT.md에 넣는 키 표(마크다운). */
export function keysTable() {
  const rows = ['| 키 | 기본 표기 | 쓸 수 있는 표기 | 뜻 |', '|---|---|---|---|'];
  for (const [key, spec] of Object.entries(KEYS)) rows.push(`| \`${key}\` | ${spec.formats[0]} | ${spec.formats.join(', ')} | ${spec.desc} |`);
  for (const [field, spec] of Object.entries(QUARTER_FIELDS)) rows.push(`| \`hub.q.${field}\` · \`hub.q_YYYY_Q.${field}\` | ${spec.formats[0]} | ${spec.formats.join(', ')} | ${spec.desc} |`);
  return rows.join('\n');
}

// ── HTML 글자 ──────────────────────────────────────────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', hellip: '…' };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** 마크업 조각 → 읽는 글자(태그·주석 제거, 낱말 잇기 문자 제거, 공백 정리). */
export function textOf(html) {
  return decodeEntities(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' '))
    .replace(/[⁠​­]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const escapeText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escapeAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

// ── 그림 ───────────────────────────────────────────────────

/** JPEG의 SOF 표시에서 가로·세로를 읽는다. */
export function jpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('JPEG 파일이 아닙니다');
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  throw new Error('JPEG 크기를 읽지 못했습니다');
}
