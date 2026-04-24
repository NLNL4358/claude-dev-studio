/**
 * SSH 원격 로그 파일 통합 분석 (Phase 27 — log_analyze).
 *
 * 핵심 트릭: 22GB raw 파일을 네트워크로 다 가져오면 안 됨.
 * 서버측 awk로 ERROR/WARN/FATAL 라인 + 다음 5줄(stack trace) 필터링 +
 * 레벨 카운트만 별도로 보냄. 매치 라인은 보통 전체의 <1%라 22GB → 수십 MB.
 *
 * 클라이언트는 받은 매치 라인을 analyzeFile.ts와 동일 알고리즘으로 그룹화/히스토그램.
 *
 * awk 스크립트 한 줄로 요약:
 * - level 카운트는 모든 라인 검사
 * - matched line + 다음 N줄은 그대로 출력 (FILTER 마커로 구분)
 * - 마지막에 STATS 마커 + 카운트 출력
 *
 * 시간 한계: 22GB awk 1패스 = 1~2분 (서버 디스크 IO 한계).
 */

import { Client, type ConnectConfig } from 'ssh2';
import { promises as fsp } from 'node:fs';
import type { LogAnalyzeResult, LogErrorGroup, LogHistogramBucket, SshAuthMethod } from '@shared/types';
import { detectLevel, detectTimestamp, isContinuationLine } from './patternDetector';

const MAX_ERROR_GROUPS = 10;
const MAX_WARN_GROUPS = 5;
const MAX_HISTOGRAM_BUCKETS = 48;
const STACK_TRACE_CAPTURE_LINES = 5;
/** SSH awk 1회 최대 30분 (대용량 파일 대비) */
const SSH_ANALYZE_TIMEOUT_MS = 30 * 60 * 1000;

interface MutableGroup {
  signature: string;
  count: number;
  firstSeenAtMs: number | null;
  lastSeenAtMs: number | null;
  sampleStackTrace: string[];
}

export interface SshAnalyzeOpts {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKeyPath?: string;
  authMethod: SshAuthMethod;
  remotePath: string;
  fileName: string;
}

export async function analyzeSshFile(opts: SshAnalyzeOpts): Promise<LogAnalyzeResult> {
  const startTs = Date.now();

  const cfg: ConnectConfig = {
    host: opts.host,
    port: opts.port,
    username: opts.username,
    readyTimeout: 15000
  };
  if (opts.authMethod === 'key') {
    if (!opts.privateKeyPath) throw new Error('SSH 키 파일 경로가 필요합니다.');
    cfg.privateKey = await fsp.readFile(opts.privateKeyPath);
    if (opts.password) cfg.passphrase = opts.password;
  } else {
    if (!opts.password) throw new Error('SSH 비밀번호가 필요합니다.');
    cfg.password = opts.password;
  }

  const { stdout, fileSize } = await runRemoteAwk(cfg, opts.remotePath);

  // 출력 파싱
  // 형식:
  //   <매치 라인 + stack trace> (출력 그대로)
  //   ...
  //   ---STATS---
  //   ERROR=234
  //   WARN=1234
  //   INFO=234567
  //   DEBUG=12
  //   OTHER=123
  //   LINES=21500000
  const statsIdx = stdout.lastIndexOf('---STATS---');
  if (statsIdx < 0) {
    throw new Error('SSH analyze 응답 형식 오류: STATS 섹션 없음');
  }
  const matchedBlock = stdout.slice(0, statsIdx);
  const statsBlock = stdout.slice(statsIdx + '---STATS---'.length);

  const stats = parseStats(statsBlock);

  const { errorGroups, warnGroups, firstTsMs, lastTsMs, histogram } = aggregateMatches(matchedBlock);

  const notes: string[] = [];
  if (stats.lines === null) {
    notes.push('서버 측 라인 카운트 누락 — awk 출력 비정상.');
  }
  if (errorGroups.length === MAX_ERROR_GROUPS) {
    notes.push(`ERROR 그룹 ${MAX_ERROR_GROUPS}개로 잘림 (실제 더 많을 수 있음).`);
  }

  return {
    fileName: opts.fileName,
    fileSize,
    linesScanned: stats.lines ?? 0,
    scanDurationMs: Date.now() - startTs,
    timeRange: {
      first: firstTsMs !== null ? new Date(firstTsMs).toISOString() : null,
      last: lastTsMs !== null ? new Date(lastTsMs).toISOString() : null
    },
    levelCounts: {
      ERROR: stats.error,
      WARN: stats.warn,
      INFO: stats.info,
      DEBUG: stats.debug,
      OTHER: stats.other
    },
    histogram,
    errorGroups,
    warnGroups,
    notes
  };
}

/** SSH 연결 + 원격 awk 실행 + stdout 수집. fileSize도 같이 반환 */
function runRemoteAwk(
  cfg: ConnectConfig,
  remotePath: string
): Promise<{ stdout: string; fileSize: number }> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    let settled = false;
    const finish = (err: Error | null, data?: { stdout: string; fileSize: number }): void => {
      if (settled) return;
      settled = true;
      try {
        client.end();
      } catch {
        /* noop */
      }
      if (err) reject(err);
      else resolve(data!);
    };

    client.on('ready', () => {
      // 1. wc -c로 파일 크기 + awk 분석 합쳐서 한 번에 실행
      // awk: ERROR/WARN/FATAL 매치 시 그 라인 + 직후 5줄 출력. 모든 라인 카운트.
      const remote = shellQuote(remotePath);
      const awk = `nice -n 19 awk '
BEGIN {
  IGNORECASE=1
  capture=0
  ERR=0; WRN=0; INF=0; DBG=0; OTH=0; LINES=0
}
{
  LINES++
  if (capture > 0) {
    if ($0 ~ /^[\\t ]/ || $0 ~ /^at / || $0 ~ /^Caused by/) {
      print
      capture--
      next
    } else {
      capture=0
    }
  }
  if ($0 ~ /\\[(ERROR|FATAL)\\]|\\b(ERROR|FATAL):|\\bERROR\\b|\\bFATAL\\b/) {
    ERR++
    print
    capture=${STACK_TRACE_CAPTURE_LINES}
    next
  }
  if ($0 ~ /\\[WARN\\]|\\bWARN:|\\bWARN\\b|\\bWARNING\\b/) {
    WRN++
    print
    capture=${STACK_TRACE_CAPTURE_LINES}
    next
  }
  if ($0 ~ /\\[INFO\\]|\\bINFO:/) { INF++; next }
  if ($0 ~ /\\[(DEBUG|TRACE)\\]|\\b(DEBUG|TRACE):/) { DBG++; next }
  OTH++
}
END {
  print "---STATS---"
  print "ERROR=" ERR
  print "WARN=" WRN
  print "INFO=" INF
  print "DEBUG=" DBG
  print "OTHER=" OTH
  print "LINES=" LINES
}
' ${remote}`;
      const cmd = `wc -c < ${remote}; echo "---SIZE-END---"; ${awk}`;

      client.exec(cmd, (err, stream) => {
        if (err) {
          finish(err);
          return;
        }
        let out = '';
        let errOut = '';
        stream.on('data', (chunk: Buffer) => (out += chunk.toString('utf-8')));
        stream.stderr.on('data', (chunk: Buffer) => (errOut += chunk.toString('utf-8')));
        stream.on('close', (code: number) => {
          if (code !== 0 && !out) {
            finish(new Error(errOut.trim() || `awk 실패 (exit ${code})`));
            return;
          }
          const sizeEnd = out.indexOf('---SIZE-END---');
          if (sizeEnd < 0) {
            finish(new Error('awk 응답 형식 오류: SIZE-END 마커 없음'));
            return;
          }
          const fileSize = Number(out.slice(0, sizeEnd).trim());
          const stdout = out.slice(sizeEnd + '---SIZE-END---'.length);
          finish(null, { stdout, fileSize: Number.isFinite(fileSize) ? fileSize : 0 });
        });
      });
    });

    client.on('error', (err) => finish(err));

    try {
      client.connect(cfg);
    } catch (err) {
      finish(err as Error);
    }

    setTimeout(() => finish(new Error(`SSH analyze 타임아웃 (${SSH_ANALYZE_TIMEOUT_MS / 1000}초)`)), SSH_ANALYZE_TIMEOUT_MS);
  });
}

interface ServerStats {
  error: number;
  warn: number;
  info: number;
  debug: number;
  other: number;
  lines: number | null;
}

function parseStats(block: string): ServerStats {
  const get = (k: string): number | null => {
    const m = block.match(new RegExp(`${k}=(\\d+)`));
    return m ? Number(m[1]) : null;
  };
  return {
    error: get('ERROR') ?? 0,
    warn: get('WARN') ?? 0,
    info: get('INFO') ?? 0,
    debug: get('DEBUG') ?? 0,
    other: get('OTHER') ?? 0,
    lines: get('LINES')
  };
}

/** awk가 보낸 매치 라인 + stack trace를 client-side에서 그룹화 / 히스토그램 */
function aggregateMatches(block: string): {
  errorGroups: LogErrorGroup[];
  warnGroups: LogErrorGroup[];
  firstTsMs: number | null;
  lastTsMs: number | null;
  histogram: LogHistogramBucket[];
} {
  const errors = new Map<string, MutableGroup>();
  const warns = new Map<string, MutableGroup>();
  const histogramMap = new Map<string, LogHistogramBucket>();
  let firstTsMs: number | null = null;
  let lastTsMs: number | null = null;

  let captureForGroup: {
    primaryLine: string;
    primaryLevel: 'ERROR' | 'WARN';
    primaryTsMs: number | null;
    stackLines: string[];
  } | null = null;

  const flushCapture = (): void => {
    if (!captureForGroup) return;
    const { primaryLine, primaryLevel, primaryTsMs, stackLines } = captureForGroup;
    const signature = computeSignature(primaryLine, stackLines);
    const map = primaryLevel === 'ERROR' ? errors : warns;
    let g = map.get(signature);
    if (!g) {
      g = {
        signature,
        count: 0,
        firstSeenAtMs: null,
        lastSeenAtMs: null,
        sampleStackTrace: [primaryLine, ...stackLines].slice(0, STACK_TRACE_CAPTURE_LINES + 1)
      };
      map.set(signature, g);
    }
    g.count++;
    if (primaryTsMs !== null) {
      if (g.firstSeenAtMs === null || primaryTsMs < g.firstSeenAtMs) g.firstSeenAtMs = primaryTsMs;
      if (g.lastSeenAtMs === null || primaryTsMs > g.lastSeenAtMs) g.lastSeenAtMs = primaryTsMs;
    }
    captureForGroup = null;
  };

  for (const rawLine of block.split('\n')) {
    if (!rawLine) continue;
    const ts = detectTimestamp(rawLine);
    const tsMs = ts ? Date.parse(ts.iso) : null;
    if (tsMs !== null && !Number.isNaN(tsMs)) {
      if (firstTsMs === null || tsMs < firstTsMs) firstTsMs = tsMs;
      if (lastTsMs === null || tsMs > lastTsMs) lastTsMs = tsMs;
    }

    if (captureForGroup && isContinuationLine(rawLine)) {
      if (captureForGroup.stackLines.length < STACK_TRACE_CAPTURE_LINES) {
        captureForGroup.stackLines.push(rawLine);
      }
      continue;
    }
    if (captureForGroup) flushCapture();

    const level = detectLevel(rawLine);
    if (level === 'ERROR' || level === 'FATAL') {
      captureForGroup = {
        primaryLine: rawLine,
        primaryLevel: 'ERROR',
        primaryTsMs: tsMs,
        stackLines: []
      };
    } else if (level === 'WARN') {
      captureForGroup = {
        primaryLine: rawLine,
        primaryLevel: 'WARN',
        primaryTsMs: tsMs,
        stackLines: []
      };
    }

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
    }
  }
  flushCapture();

  return {
    errorGroups: sortAndTrim(errors, MAX_ERROR_GROUPS),
    warnGroups: sortAndTrim(warns, MAX_WARN_GROUPS),
    firstTsMs,
    lastTsMs,
    histogram: [...histogramMap.values()]
      .sort((a, b) => (a.bucket < b.bucket ? -1 : 1))
      .slice(-MAX_HISTOGRAM_BUCKETS)
  };
}

function computeSignature(primary: string, stack: string[]): string {
  const exceptionMatch = primary.match(/([\w.]+(?:Exception|Error|Throwable))[: ]/);
  if (exceptionMatch) {
    const exClass = exceptionMatch[1];
    for (const line of stack) {
      const atMatch = line.match(/at\s+([\w$.]+(?:\([^)]*\))?)/);
      if (atMatch) return `${exClass} @ ${atMatch[1]}`;
    }
    return exClass;
  }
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

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
