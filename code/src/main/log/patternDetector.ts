/**
 * 로그 라인 자동 패턴 감지 (Phase 25-A).
 *
 * 사용자가 정규식 입력하지 않게 본 앱이 흔한 로그 포맷을 자동 감지.
 * 모두 순수 함수 — 외부 IO·state 없음.
 *
 * 지원 패턴:
 * - 타임스탬프: ISO 8601 / Tomcat / syslog / nginx
 * - 레벨: 대괄호 [ERROR] / 콜론 ERROR: / key=value level=error
 * - 멀티라인 병합: 다음 라인이 공백/탭으로 시작 또는 'at xxx', 'Caused by:' 패턴
 *
 * 감지 실패는 OK — 그냥 텍스트로 다루고 시각 기반 기능만 비활성화.
 */

import type { LogLevel, LogPatternHints } from '@shared/types';

// ── 타임스탬프 ────────────────────────────────────────

const MONTHS: Record<string, string> = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'
};

interface TsMatch {
  iso: string;
  matched: 'iso' | 'tomcat' | 'syslog' | 'nginx';
}

/** ISO 8601: 2026-04-22 14:32:01.123 또는 2026-04-22T14:32:01Z */
const RE_ISO =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:[.,](\d{1,6}))?(Z|[+-]\d{2}:?\d{2})?/;

/** Tomcat: 22-Apr-2026 14:32:01.123 */
const RE_TOMCAT =
  /^(\d{2})-([A-Z][a-z]{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?/;

/** syslog: Apr 22 14:32:01 (연도 없음 — 현재 연도로 가정) */
const RE_SYSLOG = /^([A-Z][a-z]{2}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2})/;

/** nginx: [22/Apr/2026:14:32:01 +0900] */
const RE_NGINX =
  /\[(\d{2})\/([A-Z][a-z]{2})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})\]/;

export function detectTimestamp(line: string): TsMatch | null {
  let m: RegExpMatchArray | null;

  m = line.match(RE_ISO);
  if (m) {
    const [, y, mo, d, h, mi, s, ms, tz] = m;
    const fract = ms ? `.${ms.padEnd(3, '0').slice(0, 3)}` : '';
    const tzStr = tz ?? '';
    return { iso: `${y}-${mo}-${d}T${h}:${mi}:${s}${fract}${tzStr}`, matched: 'iso' };
  }

  m = line.match(RE_TOMCAT);
  if (m) {
    const [, d, mon, y, h, mi, s, ms] = m;
    const moNum = MONTHS[mon] ?? '01';
    const fract = ms ? `.${ms.padEnd(3, '0').slice(0, 3)}` : '';
    return { iso: `${y}-${moNum}-${d}T${h}:${mi}:${s}${fract}`, matched: 'tomcat' };
  }

  m = line.match(RE_NGINX);
  if (m) {
    const [, d, mon, y, h, mi, s, tz] = m;
    const moNum = MONTHS[mon] ?? '01';
    // tz 형식: +0900 → +09:00
    const tzFormatted = `${tz.slice(0, 3)}:${tz.slice(3)}`;
    return { iso: `${y}-${moNum}-${d}T${h}:${mi}:${s}${tzFormatted}`, matched: 'nginx' };
  }

  m = line.match(RE_SYSLOG);
  if (m) {
    const [, mon, d, h, mi, s] = m;
    const moNum = MONTHS[mon] ?? '01';
    const dPad = d.padStart(2, '0');
    const year = new Date().getUTCFullYear();
    return { iso: `${year}-${moNum}-${dPad}T${h}:${mi}:${s}`, matched: 'syslog' };
  }

  return null;
}

// ── 레벨 ──────────────────────────────────────────────

const RE_LEVEL_BRACKET = /\[\s*(TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)\s*\]/i;
const RE_LEVEL_COLON = /\b(TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)\s*:/i;
const RE_LEVEL_KV = /\b(?:level|severity)\s*=\s*"?(TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)"?/i;

function normalize(raw: string): LogLevel {
  const u = raw.toUpperCase();
  if (u === 'WARNING') return 'WARN';
  return u as LogLevel;
}

export function detectLevel(line: string): LogLevel | null {
  const m =
    line.match(RE_LEVEL_BRACKET) ??
    line.match(RE_LEVEL_COLON) ??
    line.match(RE_LEVEL_KV);
  return m ? normalize(m[1]) : null;
}

// ── 멀티라인 ────────────────────────────────────────

/**
 * 다음 라인이 이전 entry에 병합되어야 하는지 판단.
 * 병합 조건:
 *  - 공백/탭으로 시작 (스택트레이스 들여쓰기)
 *  - 'at xxx.yyy(...)' 패턴
 *  - 'Caused by:' / 'Suppressed:' 시작
 *  - 라인 첫 머리에 타임스탬프가 없음 (감지 가능 패턴 기준)
 */
export function isContinuationLine(line: string): boolean {
  if (!line) return false;
  if (/^[ \t]/.test(line)) return true;
  if (/^(at\s+[\w$.]+\(|Caused by:|Suppressed:|\.\.\. \d+ more)/i.test(line)) return true;
  // 타임스탬프로 시작하면 새 entry
  if (detectTimestamp(line) !== null) return false;
  return false;
}

// ── 샘플 라인으로 패턴 추정 (모달 [연결 테스트]용) ──

export function inferPatternsFromSample(lines: string[]): LogPatternHints {
  const hints: LogPatternHints = { multilineDetected: false };

  // 타임스탬프: 가장 빈도 높은 패턴
  const tsCount: Record<string, number> = { iso: 0, tomcat: 0, syslog: 0, nginx: 0 };
  for (const l of lines) {
    const ts = detectTimestamp(l);
    if (ts) tsCount[ts.matched]++;
  }
  const tsBest = Object.entries(tsCount).sort((a, b) => b[1] - a[1])[0];
  if (tsBest && tsBest[1] > 0) {
    hints.timestampPattern = tsBest[0] as LogPatternHints['timestampPattern'];
  }

  // 레벨: 가장 흔한 매칭 패턴
  let bracket = 0, colon = 0, kv = 0;
  for (const l of lines) {
    if (RE_LEVEL_BRACKET.test(l)) bracket++;
    else if (RE_LEVEL_COLON.test(l)) colon++;
    else if (RE_LEVEL_KV.test(l)) kv++;
  }
  if (bracket >= colon && bracket >= kv && bracket > 0) hints.levelPattern = 'bracket';
  else if (colon >= kv && colon > 0) hints.levelPattern = 'colon';
  else if (kv > 0) hints.levelPattern = 'kv';

  // 멀티라인: 한 줄이라도 continuation이면 감지됨
  hints.multilineDetected = lines.some((l) => isContinuationLine(l));

  return hints;
}
