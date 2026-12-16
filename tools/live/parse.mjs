// 공개 HTML에서 값을 읽는 함수들. 찾지 못하거나 모양이 다르면 오류를 던진다(조용히 넘어가지 않는다).
import { textOf, kstIso } from './lib.mjs';

const stripComments = html => html.replace(/<!--[\s\S]*?-->/g, '');

/** '881,402' → 881402. 숫자 모양이 아니면 오류. */
export function toInt(s, what) {
  const t = String(s).trim();
  if (!/^(\d{1,3}(,\d{3})+|\d+)$/.test(t)) throw new Error(`${what}: 숫자가 아닙니다 (${JSON.stringify(t)})`);
  return Number(t.replace(/,/g, ''));
}

/** 'YYYY.MM.DD' → 'YYYY-MM-DD' */
const dotDay = s => s.replace(/^(\d{4})\.(\d{2})\.(\d{2})$/, '$1-$2-$3');

const COUNTS = /기사\s*([\d,]+)\s*건\s*·\s*대학\s*([\d,]+)\s*곳\s*·\s*언론\s*([\d,]+)\s*곳/;

/**
 * 허브 바닥글: '기사 881,402건 · 대학 233곳 · 언론 477곳 · 마지막 수집 2026.12.16 12:41'.
 * 허브가 DB를 못 읽어 저장본으로 답하면 '미리 받아 둔 목록 …'이 되므로 실패로 본다.
 */
export function parseFooter(html) {
  const m = stripComments(html).match(/<p class="foot-stamp">([\s\S]*?)<\/p>/);
  if (!m) throw new Error('허브 바닥글의 숫자 줄(p.foot-stamp)을 찾지 못했습니다');
  const text = textOf(m[1]);
  if (/미리 받아 둔 목록/.test(text)) throw new Error(`허브가 DB 대신 저장본으로 응답했습니다(바닥글 "${text}"). 옛 값일 수 있어 쓰지 않습니다`);
  const c = text.match(COUNTS);
  if (!c) throw new Error(`허브 바닥글에서 "기사 N건 · 대학 N곳 · 언론 N곳"을 찾지 못했습니다(바닥글 "${text}")`);
  const t = m[1].match(/<time\b[^>]*\bdatetime="([^"]+)"[^>]*>([\s\S]*?)<\/time>/i);
  if (!t || !/마지막 수집/.test(textOf(t[2]))) throw new Error(`허브 바닥글에서 "마지막 수집" 시각을 찾지 못했습니다(바닥글 "${text}")`);
  const at = new Date(t[1]);
  if (!Number.isFinite(at.getTime())) throw new Error(`허브 바닥글의 수집 시각을 읽지 못했습니다: ${t[1]}`);
  return {
    articles: toInt(c[1], '바닥글 기사 수'),
    universities: toInt(c[2], '바닥글 대학 수'),
    outlets: toInt(c[3], '바닥글 언론 수'),
    collected_at: kstIso(at),
    text,
  };
}

/**
 * /articles 목록 머리의 '국문 730,771건'. 같은 화면의 '전체 기사 730,771건'(낭독용)이나 바닥글 '기사 N건'과 헷갈리지 않게 '국문' 라벨로 찾는다.
 */
export function parseArticlesKo(html) {
  const clean = stripComments(html);
  const at = clean.indexOf('id="list-title"');
  if (at >= 0) {
    const head = clean.slice(at, at + 800).match(/<p class="num">([\s\S]*?)<\/p>/);
    const m = head && textOf(head[1]).match(/^국문\s*([\d,]+)\s*건$/);
    if (m) return { articles_ko: toInt(m[1], '국문 기사 수'), text: textOf(head[1]) };
  }
  // 목록 머리 모양이 바뀐 경우: 화면 전체에서 '국문 N건'이 한 가지 값으로만 나올 때만 쓴다.
  const found = [...new Set([...textOf(clean).matchAll(/국문\s*([\d,]+)\s*건/g)].map(x => x[1]))];
  if (found.length === 1) return { articles_ko: toInt(found[0], '국문 기사 수'), text: `국문 ${found[0]}건` };
  throw new Error(found.length ? `/articles에서 "국문 N건"이 여러 값으로 나옵니다: ${found.join(', ')}` : '/articles에서 "국문 N건"을 찾지 못했습니다');
}

const QUARTER_LABELS = {
  기사정보정정요청: 'corrections',
  작성자표기정정이름가리기요청: 'byline',
  수집공개제외요청: 'exclusions',
  처리한요청: 'processed',
  처리중인요청: 'pending',
  평균처리일수: 'avg',
};

function parseAvg(text) {
  if (text === '하루 안') return { under_one_day: true, days: null, none: false, label_ko: text };
  if (text === '처리한 요청 없음') return { under_one_day: false, days: null, none: true, label_ko: text };
  const m = text.match(/^([\d,.]+)일$/);
  if (m) {
    const days = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(days) && days >= 1) return { under_one_day: false, days, none: false, label_ko: text };
  }
  throw new Error(`투명성 보고서의 평균 처리 일수를 읽지 못했습니다: "${text}"`);
}

/** 운영 투명성 보고서: 기준일, 수집을 멈춘 언론, 분기별 요청 처리, 최근 30일·전체 기간 기사 분포. */
export function parseTransparency(html) {
  const clean = stripComments(html);
  const stampM = clean.match(/<p class="transparency-stamp">([\s\S]*?)<\/p>/);
  const stamp = stampM ? textOf(stampM[1]) : '';
  const stampDay = stamp.match(/^(\d{4}\.\d{2}\.\d{2})\s*(현재|집계)$/);
  if (!stampDay) throw new Error(`투명성 보고서의 기준일 줄을 찾지 못했습니다("${stamp}"). 요청 집계를 불러오지 못한 상태일 수 있습니다`);
  if (stampDay[2] !== '현재') throw new Error(`투명성 보고서가 실시간 집계가 아니라 저장된 집계("${stamp}")를 보여 줍니다. 옛 값일 수 있어 쓰지 않습니다`);

  const stoppedM = clean.match(/<section aria-labelledby="stopped-title">([\s\S]*?)<\/section>/);
  const stoppedT = stoppedM && textOf(stoppedM[1]).match(/언론 수\s*([\d,]+)\s*곳/);
  if (!stoppedT) throw new Error('투명성 보고서에서 "수집을 멈춘 언론" 수를 찾지 못했습니다');

  const quarters = [];
  for (const q of clean.matchAll(/<section aria-labelledby="q-(\d{4})-([1-4])">([\s\S]*?)<\/section>/g)) {
    const [, year, quarter, body] = q;
    const where = `${year}년 ${quarter}분기`;
    const h2 = body.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    const range = textOf(body).match(/집계 기간\s*(\d{4}\.\d{2}\.\d{2})\s*~\s*(\d{4}\.\d{2}\.\d{2})/);
    if (!range) throw new Error(`투명성 보고서 ${where}의 집계 기간을 찾지 못했습니다`);
    const item = { year: +year, quarter: +quarter, from: dotDay(range[1]), to: dotDay(range[2]), in_progress: /진행 중/.test(h2 ? textOf(h2[1]) : '') };
    for (const d of body.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)) {
      const label = textOf(d[1]).replace(/[\s·]/g, '');
      const field = QUARTER_LABELS[label];
      if (!field) continue; // 새 칸이 생겨도 아는 칸만 읽는다
      const value = textOf(d[2]);
      if (field === 'avg') item.avg = parseAvg(value);
      else {
        const n = value.match(/^([\d,]+)건$/);
        if (!n) throw new Error(`투명성 보고서 ${where}의 "${textOf(d[1])}" 값을 읽지 못했습니다: "${value}"`);
        item[field] = toInt(n[1], `${where} ${textOf(d[1])}`);
      }
    }
    for (const need of ['corrections', 'byline', 'exclusions', 'processed', 'avg'])
      if (item[need] === undefined) throw new Error(`투명성 보고서 ${where}에서 ${need} 칸을 찾지 못했습니다`);
    if (item.processed > item.corrections + item.byline + item.exclusions)
      throw new Error(`투명성 보고서 ${where}: 처리한 요청(${item.processed})이 받은 요청 합계보다 많습니다`);
    quarters.push(item);
  }
  if (!quarters.length) throw new Error('투명성 보고서에서 분기별 요청 처리 절을 찾지 못했습니다');
  quarters.sort((a, b) => b.year * 4 + b.quarter - (a.year * 4 + a.quarter));

  const all = textOf(clean);
  const pair = label => {
    const m = clean.match(new RegExp(`<dt>${label}</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`));
    const c = m && textOf(m[1]).match(COUNTS);
    if (!c) throw new Error(`투명성 보고서에서 "${label}" 기사·대학·언론 수를 찾지 못했습니다(분포 절을 불러오지 못했을 수 있습니다)`);
    return { articles: toInt(c[1], `${label} 기사 수`), universities: toInt(c[2], `${label} 대학 수`), outlets: toInt(c[3], `${label} 언론 수`) };
  };
  const r30 = all.match(/최근 30일은\s*(\d{4}\.\d{2}\.\d{2})\s*~\s*(\d{4}\.\d{2}\.\d{2})/);
  if (!r30) throw new Error('투명성 보고서에서 최근 30일의 기간을 찾지 못했습니다');
  const totalAt = all.match(/전체 기간은\s*(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})까지/);
  if (!totalAt) throw new Error('투명성 보고서에서 전체 기간을 센 시각을 찾지 못했습니다');
  return {
    as_of: dotDay(stampDay[1]),
    stopped_outlets: toInt(stoppedT[1], '수집을 멈춘 언론 수'),
    quarters,
    recent30: { ...pair('최근 30일'), from: dotDay(r30[1]), to: dotDay(r30[2]) },
    total: { ...pair('전체 기간'), counted_at: `${totalAt[1]}-${totalAt[2]}-${totalAt[3]}T${totalAt[4]}:${totalAt[5]}:00+09:00` },
  };
}

/** 대언넷 홈: '최신 활동' 머리의 '전체 313건 보기'. 아래 숫자 줄의 '홈페이지에 남긴 활동 기록'은 맞춰 보기만 한다. */
export function parseNetwork(html) {
  const clean = stripComments(html);
  const at = clean.indexOf('id="newsTitle"');
  const m = at >= 0 && textOf(clean.slice(at, at + 600)).match(/전체\s*([\d,]+)\s*건\s*보기/);
  if (!m) throw new Error('대언넷 홈의 "최신 활동 · 전체 N건 보기"를 찾지 못했습니다');
  const activities = toInt(m[1], '대언넷 활동 수');
  const ledger = clean.match(/<dt>홈페이지에 남긴 활동 기록<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/);
  const warnings = [];
  if (!ledger) warnings.push('대언넷 홈의 "홈페이지에 남긴 활동 기록" 숫자를 찾지 못해 맞춰 보지 못했습니다');
  else if (textOf(ledger[1]) !== m[1]) warnings.push(`대언넷 홈의 두 숫자가 다릅니다: 전체 ${m[1]}건 보기 / 활동 기록 ${textOf(ledger[1])}`);
  return { activities, warnings };
}
