/**
 * 로그 파일 통합 분석 (Phase 27 — log_analyze).
 *
 * 22GB 같은 대용량 파일도 raw 라인을 Claude한테 안 보내고 집계만 보내서
 * Claude 토큰 비용을 파일 크기와 무관하게 만든다.
 *
 * 알고리즘:
 * 1. 라인 단위 스트림 (Node fs.createReadStream + readline)
 * 2. 각 라인 → patternDetector로 ts/level 추출
 * 3. ERROR/WARN/FATAL 라인 → 다음 5줄까지 "stack trace candidate"로 보관
 * 4. 시그니처 = 첫 비어있지 않은 stack frame ("at com.example..." 같은 거)
 *    또는 Exception 클래스명
 * 5. 시그니처 별로 group 카운트 + 시간 범위 + 샘플 보관
 * 6. 1시간 버킷 히스토그램 (시간순, 최대 48개 = 2일)
 *
 * 종료 후 LogAnalyzeResult 반환. raw 라인은 group당 stack trace 5줄만 포함.
 */

import fs from 'node:fs';
import readline from 'node:readline';
import { promises as fsp } from 'node:fs';
import type { LogAnalyzeResult, LogErrorGroup, LogHistogramBucket } from '@shared/types';
import { detectLevel, detectTimestamp, isContinuationLine } from './patternDetector';

const MAX_ERROR_GROUPS = 10;
const MAX_WARN_GROUPS = 5;
const MAX_HISTOGRAM_BUCKETS = 48;
const STACK_TRACE_CAPTURE_LINES = 5;
/** 안전 한계 — 한 번에 1억 라인 넘으면 중단 (현실엔 22GB도 ~2.2억 라인이지만 보통 ERROR/WARN 밀도 낮음) */
const MAX_LINES_TO_SCAN = 100_000_000;

interface MutableGroup {
  signature: string;
  count: number;
  firstSeenAtMs: number | null;
  lastSeenAtMs: number | null;
  sampleStackTrace: string[];
}

export async function analyzeLocalFile(
  filePath: string,
  encoding: BufferEncoding = 'utf-8'
): Promise<LogAnalyzeResult> {
  const startTs = Date.now();
  const stat = await fsp.stat(filePath);
  const fileName = filePath.split(/[/\\]/).pop() ?? filePath;

  const levelCounts = { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0, OTHER: 0 };
  const histogramMap = new Map<string, LogHistogramBucket>();
  const errorGroups = new Map<string, MutableGroup>();
  const warnGroups = new Map<string, MutableGroup>();

  let firstTsMs: number | null = null;
  let lastTsMs: number | null = null;
  let linesScanned = 0;
  let truncated = false;

  /** 직전 ERROR/WARN 라인 + stack trace 누적 buffer */
  let captureForGroup: {
    primaryLine: string;
    primaryLevel: 'ERROR' | 'WARN';
    primaryTsMs: number | null;
    stackLines: string[];
    remaining: number;
  } | null = null;

  const flushCapture = (): void => {
    if (!captureForGroup) return;
    const { primaryLine, primaryLevel, primaryTsMs, stackLines } = captureForGroup;
    const signature = computeSignature(primaryLine, stackLines);
    const groupMap = primaryLevel === 'ERROR' ? errorGroups : warnGroups;
    let g = groupMap.get(signature);
    if (!g) {
      g = {
        signature,
        count: 0,
        firstSeenAtMs: null,
        lastSeenAtMs: null,
        sampleStackTrace: [primaryLine, ...stackLines].slice(
          0,
          STACK_TRACE_CAPTURE_LINES + 1
        )
      };
      groupMap.set(signature, g);
    }
    g.count++;
    if (primaryTsMs !== null) {
      if (g.firstSeenAtMs === null || primaryTsMs < g.firstSeenAtMs) g.firstSeenAtMs = primaryTsMs;
      if (g.lastSeenAtMs === null || primaryTsMs > g.lastSeenAtMs) g.lastSeenAtMs = primaryTsMs;
    }
    captureForGroup = null;
  };

  const stream = fs.createReadStream(filePath, { encoding });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  await new Promise<void>((resolve, reject) => {
    rl.on('line', (rawLine) => {
      if (linesScanned >= MAX_LINES_TO_SCAN) {
        truncated = true;
        rl.close();
        return;
      }
      linesScanned++;

      const ts = detectTimestamp(rawLine);
      const tsMs = ts ? Date.parse(ts.iso) : null;
      if (tsMs !== null && !Number.isNaN(tsMs)) {
        if (firstTsMs === null) firstTsMs = tsMs;
        lastTsMs = tsMs;
      }

      // 멀티라인 stack trace 캡쳐 진행 중인가?
      if (captureForGroup && captureForGroup.remaining > 0 && isContinuationLine(rawLine)) {
        captureForGroup.stackLines.push(rawLine);
        captureForGroup.remaining--;
        if (captureForGroup.remaining === 0) flushCapture();
        return;
      }
      if (captureForGroup) flushCapture();

      const level = detectLevel(rawLine);
      if (level === 'ERROR' || level === 'FATAL') {
        levelCounts.ERROR++;
        captureForGroup = {
          primaryLine: rawLine,
          primaryLevel: 'ERROR',
          primaryTsMs: tsMs,
          stackLines: [],
          remaining: STACK_TRACE_CAPTURE_LINES
        };
      } else if (level === 'WARN') {
        levelCounts.WARN++;
        captureForGroup = {
          primaryLine: rawLine,
          primaryLevel: 'WARN',
          primaryTsMs: tsMs,
          stackLines: [],
          remaining: STACK_TRACE_CAPTURE_LINES
        };
      } else if (level === 'INFO') {
        levelCounts.INFO++;
      } else if (level === 'DEBUG' || level === 'TRACE') {
        levelCounts.DEBUG++;
      } else {
        levelCounts.OTHER++;
      }

      // 히스토그램 — 1시간 버킷
      if (tsMs !== null) {
        const bucketMs = Math.floor(tsMs / (60 * 60 * 1000)) * (60 * 60 * 1000);
        const bucketKey = new Date(bucketMs).toISOString().slice(0, 13) + ':00';
        let bucket = histogramMap.get(bucketKey);
        if (!bucket) {
          bucket = { bucket: bucketKey, ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0 };
          histogramMap.set(bucketKey, bucket);
        }
        if (level === 'ERROR' || level === 'FATAL') bucket.ERROR++;
        else if (level === 'WARN') bucket.WARN++;
        else if (level === 'INFO') bucket.INFO++;
        else if (level === 'DEBUG' || level === 'TRACE') bucket.DEBUG++;
      }
    });
    rl.on('close', () => {
      flushCapture();
      resolve();
    });
    rl.on('error', reject);
    stream.on('error', reject);
  });

  // top N 그룹 추출 (count 내림차순)
  const topErrors = sortAndTrim(errorGroups, MAX_ERROR_GROUPS);
  const topWarns = sortAndTrim(warnGroups, MAX_WARN_GROUPS);

  // 히스토그램 — 시간 오름차순, 최대 48개 (가장 최근 48시간 우선)
  const histogram = [...histogramMap.values()]
    .sort((a, b) => (a.bucket < b.bucket ? -1 : 1))
    .slice(-MAX_HISTOGRAM_BUCKETS);

  const notes: string[] = [];
  if (truncated) {
    notes.push(
      `최대 ${MAX_LINES_TO_SCAN.toLocaleString()} 라인까지만 분석. 파일이 매우 큼 — 회전된 작은 파일을 권장.`
    );
  }
  if (errorGroups.size > MAX_ERROR_GROUPS) {
    notes.push(`ERROR 그룹 ${errorGroups.size}개 중 상위 ${MAX_ERROR_GROUPS}개만 표시.`);
  }
  if (warnGroups.size > MAX_WARN_GROUPS) {
    notes.push(`WARN 그룹 ${warnGroups.size}개 중 상위 ${MAX_WARN_GROUPS}개만 표시.`);
  }

  return {
    fileName,
    fileSize: stat.size,
    linesScanned,
    scanDurationMs: Date.now() - startTs,
    timeRange: {
      first: firstTsMs !== null ? new Date(firstTsMs).toISOString() : null,
      last: lastTsMs !== null ? new Date(lastTsMs).toISOString() : null
    },
    levelCounts,
    histogram,
    errorGroups: topErrors,
    warnGroups: topWarns,
    notes
  };
}

/**
 * 에러 시그니처 추출.
 *
 * 우선순위:
 * 1. primary 라인에서 'Exception' / 'Error' 클래스명 추출 (java.lang.NullPointerException 등)
 * 2. stack trace 첫 'at xxx.yyy' 추출
 * 3. fallback: primary 라인 첫 80자
 */
function computeSignature(primary: string, stack: string[]): string {
  const exceptionMatch = primary.match(/([\w.]+(?:Exception|Error|Throwable))[: ]/);
  if (exceptionMatch) {
    const exClass = exceptionMatch[1];
    // stack trace 첫 'at' 라인 찾아서 합침
    for (const line of stack) {
      const atMatch = line.match(/at\s+([\w$.]+(?:\([^)]*\))?)/);
      if (atMatch) return `${exClass} @ ${atMatch[1]}`;
    }
    return exClass;
  }
  // Exception 클래스명 못 찾으면 primary 라인 자체로 group (앞 80자)
  return primary.replace(/\s+/g, ' ').trim().slice(0, 80);
}

function sortAndTrim(map: Map<string, MutableGroup>, limit: number): LogErrorGroup[] {
  return [...map.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((g) => ({
      signature: g.signature,
      count: g.count,
      firstSeenAt: g.firstSeenAtMs !== null ? new Date(g.firstSeenAtMs).toISOString() : null,
      lastSeenAt: g.lastSeenAtMs !== null ? new Date(g.lastSeenAtMs).toISOString() : null,
      sampleStackTrace: g.sampleStackTrace
    }));
}
