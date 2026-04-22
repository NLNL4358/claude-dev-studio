/**
 * 로그 소스 라이브 구독 / 단발 조회 / 모달 [연결 테스트] 서비스 (Phase 25-A).
 *
 * 책임:
 * - 다중 BrowserWindow에서 같은 sourceId 구독 시 watcher 1개만 띄움
 * - 마지막 구독자 unsubscribe 시 watcher.close()
 * - 신규 구독자에게 recentBuffer (최근 5000개 cap) 즉시 전달
 * - 100ms batch throttle (renderer 부담 방지)
 * - tailOnce/searchOnce/getAround/testSource 단발 함수
 *
 * 비범위 (v2):
 * - 페이지네이션 (5000 라인 cap 초과 시)
 * - 사용자 정의 정규식
 */

import fs from 'node:fs';
import readline from 'node:readline';
import { promises as fsp } from 'node:fs';
import { BrowserWindow } from 'electron';
import type { LogEntry, LogTestResult } from '@shared/types';
import type { LogSourceRepo } from '@main/db/repos/logSourceRepo';
import { LogWatcher } from './logWatcher';
import {
  detectLevel,
  detectTimestamp,
  inferPatternsFromSample,
  isContinuationLine
} from './patternDetector';

const MAX_BUFFER = 5000;
const STREAM_BATCH_MS = 100;
const TAIL_MAX_BYTES = 1024 * 1024; // 1MB
const PREVIEW_LINES = 5;

interface ActiveStream {
  watcher: LogWatcher;
  subscribers: Set<number>; // BrowserWindow.id
  recentBuffer: LogEntry[];
  pendingBatch: LogEntry[];
  flushTimer: NodeJS.Timeout | null;
}

const activeStreams = new Map<string, ActiveStream>();

let repo: LogSourceRepo | null = null;

export function setLogSourceRepo(r: LogSourceRepo): void {
  repo = r;
}

function getRepo(): LogSourceRepo {
  if (!repo) throw new Error('logService: LogSourceRepo가 주입되지 않았습니다.');
  return repo;
}

// ── 라이브 구독 ────────────────────────────────────────

/**
 * BrowserWindow를 sourceId 라이브 스트림에 구독시킴.
 * 반환: 즉시 보낼 backlog (디스크에서 읽은 최근 N개 + 라이브 buffer 합산)
 *
 * 첫 구독 시 디스크에서 마지막 BACKLOG_LINES 줄을 읽어 buffer에 채움.
 * 이후 watcher가 새 라인을 받으면 buffer에 append.
 */
const BACKLOG_LINES = 200;

export async function subscribe(sourceId: string, windowId: number): Promise<LogEntry[]> {
  let stream = activeStreams.get(sourceId);
  if (!stream) {
    const source = getRepo().findById(sourceId);
    if (!source) throw new Error('로그 소스를 찾을 수 없습니다.');
    if (source.sourceType !== 'local_file' || !source.filePath) {
      throw new Error('이 소스 타입은 아직 지원되지 않습니다.');
    }

    // 디스크에서 마지막 N줄을 미리 읽어 backlog로 사용
    let initial: LogEntry[] = [];
    try {
      const rawLines = await readLastNLines(
        source.filePath,
        source.encoding as BufferEncoding,
        BACKLOG_LINES
      );
      initial = parseRawLines(rawLines);
    } catch {
      // 빈 backlog로 진행 (파일이 막 만들어졌거나 권한 등)
    }
    const startSeq = initial.length > 0 ? initial[initial.length - 1].seq : 0;

    const watcher = new LogWatcher(
      source.filePath,
      source.encoding as BufferEncoding,
      startSeq
    );
    const newStream: ActiveStream = {
      watcher,
      subscribers: new Set(),
      recentBuffer: initial.slice(),
      pendingBatch: [],
      flushTimer: null
    };
    watcher.on('entry', (entry) => {
      newStream.recentBuffer.push(entry);
      if (newStream.recentBuffer.length > MAX_BUFFER) {
        newStream.recentBuffer.splice(0, newStream.recentBuffer.length - MAX_BUFFER);
      }
      newStream.pendingBatch.push(entry);
      if (!newStream.flushTimer) {
        newStream.flushTimer = setTimeout(() => flushBatch(sourceId), STREAM_BATCH_MS);
      }
    });
    watcher.on('error', (err) => {
      broadcast(sourceId, 'log:error', err.message);
    });
    watcher.on('truncated', () => {
      newStream.recentBuffer = [];
      broadcast(sourceId, 'log:error', '__TRUNCATED__');
    });
    watcher.start();
    activeStreams.set(sourceId, newStream);
    stream = newStream;
  }
  stream.subscribers.add(windowId);
  return stream.recentBuffer.slice();
}

export function unsubscribe(sourceId: string, windowId: number): void {
  const stream = activeStreams.get(sourceId);
  if (!stream) return;
  stream.subscribers.delete(windowId);
  if (stream.subscribers.size === 0) {
    if (stream.flushTimer) clearTimeout(stream.flushTimer);
    stream.watcher.stop();
    activeStreams.delete(sourceId);
  }
}

/** 소스 삭제 시 활성 구독 정리 */
export function dropSource(sourceId: string): void {
  const stream = activeStreams.get(sourceId);
  if (stream) {
    if (stream.flushTimer) clearTimeout(stream.flushTimer);
    stream.watcher.stop();
    activeStreams.delete(sourceId);
  }
}

export function closeAllWatchers(): void {
  for (const [, stream] of activeStreams) {
    if (stream.flushTimer) clearTimeout(stream.flushTimer);
    stream.watcher.stop();
  }
  activeStreams.clear();
}

function flushBatch(sourceId: string): void {
  const stream = activeStreams.get(sourceId);
  if (!stream) return;
  if (stream.pendingBatch.length === 0) {
    stream.flushTimer = null;
    return;
  }
  const batch = stream.pendingBatch.splice(0);
  stream.flushTimer = null;
  for (const winId of stream.subscribers) {
    const win = BrowserWindow.fromId(winId);
    if (win && !win.isDestroyed()) {
      win.webContents.send('log:stream', sourceId, batch);
    }
  }
}

function broadcast(sourceId: string, channel: string, ...args: unknown[]): void {
  const stream = activeStreams.get(sourceId);
  if (!stream) return;
  for (const winId of stream.subscribers) {
    const win = BrowserWindow.fromId(winId);
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, sourceId, ...args);
    }
  }
}

// ── 단발 조회 (구독 안 함) ────────────────────────────

/**
 * 파일 마지막 N줄을 LogEntry 배열로. 라이브 구독이 있으면 buffer 사용, 없으면 디스크에서.
 */
export async function tailOnce(sourceId: string, lastN = 100): Promise<LogEntry[]> {
  const stream = activeStreams.get(sourceId);
  if (stream && stream.recentBuffer.length >= lastN) {
    return stream.recentBuffer.slice(-lastN);
  }
  const source = getRepo().findById(sourceId);
  if (!source || !source.filePath) throw new Error('로그 소스가 유효하지 않습니다.');
  const lines = await readLastNLines(source.filePath, source.encoding as BufferEncoding, lastN);
  return parseRawLines(lines);
}

/** 정규식 검색. 라이브 buffer 또는 마지막 lastN줄에서 매치. */
export async function searchOnce(
  sourceId: string,
  pattern: string,
  lastN = 1000
): Promise<LogEntry[]> {
  const re = new RegExp(pattern, 'i');
  const haystack = await tailOnce(sourceId, lastN);
  return haystack.filter((e) => re.test(e.line));
}

/** 특정 seq 기준 ±window 라인 컨텍스트 */
export async function getAround(
  sourceId: string,
  seq: number,
  window = 5
): Promise<LogEntry[]> {
  const stream = activeStreams.get(sourceId);
  const buf = stream?.recentBuffer ?? (await tailOnce(sourceId, 5000));
  const idx = buf.findIndex((e) => e.seq === seq);
  if (idx < 0) return [];
  return buf.slice(Math.max(0, idx - window), Math.min(buf.length, idx + window + 1));
}

/** 모달 [연결 테스트] — 파일 검증 + 마지막 5줄 미리보기 + 자동 감지 결과 */
export async function testSource(
  filePath: string,
  encoding: BufferEncoding
): Promise<LogTestResult> {
  if (!filePath) return { ok: false, error: '파일 경로가 비어 있습니다.' };
  if (!isAbsolutePath(filePath)) {
    return { ok: false, error: '절대 경로만 허용됩니다.' };
  }
  try {
    await fsp.access(filePath, fs.constants.R_OK);
  } catch {
    return { ok: false, error: '파일을 읽을 수 없거나 존재하지 않습니다.' };
  }
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(filePath);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
  if (!stat.isFile()) {
    return { ok: false, error: '파일이 아닙니다 (디렉토리 등).' };
  }

  let preview: string[];
  try {
    preview = await readLastNLines(filePath, encoding, PREVIEW_LINES);
  } catch (err) {
    return { ok: false, error: (err as Error).message, fileSize: stat.size };
  }
  const detected = inferPatternsFromSample(preview);
  const sampleParsed = preview.length > 0 ? parseRawLines([preview[0]])[0] : undefined;
  return {
    ok: true,
    fileSize: stat.size,
    preview,
    detected,
    sampleParsed
  };
}

// ── 헬퍼 ────────────────────────────────────────────────

/**
 * 파일 마지막 N줄을 raw 문자열 배열로 읽음.
 * 안전: 마지막 1MB만 읽음 (대용량 보호).
 */
async function readLastNLines(
  filePath: string,
  encoding: BufferEncoding,
  n: number
): Promise<string[]> {
  const stat = await fsp.stat(filePath);
  const start = Math.max(0, stat.size - TAIL_MAX_BYTES);
  return new Promise((resolve, reject) => {
    const lines: string[] = [];
    const stream = fs.createReadStream(filePath, { start, encoding });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    rl.on('line', (line) => {
      lines.push(line);
      if (lines.length > n * 2) {
        lines.splice(0, lines.length - n);
      }
    });
    rl.on('close', () => resolve(lines.slice(-n)));
    rl.on('error', reject);
    stream.on('error', reject);
  });
}

/** raw 라인들을 LogEntry로 파싱 (멀티라인 병합 포함) */
function parseRawLines(lines: string[]): LogEntry[] {
  const entries: LogEntry[] = [];
  let pending: LogEntry | null = null;
  let seq = 0;
  for (const line of lines) {
    if (isContinuationLine(line) && pending) {
      pending.line += '\n' + line;
      continue;
    }
    if (pending) entries.push(pending);
    pending = {
      seq: ++seq,
      line,
      receivedAt: Date.now(),
      parsedTs: detectTimestamp(line)?.iso,
      level: detectLevel(line)
    };
  }
  if (pending) entries.push(pending);
  return entries;
}

function isAbsolutePath(p: string): boolean {
  // Windows: C:\... 또는 \\server\share, POSIX: /
  return /^([a-zA-Z]:[\\/]|[\\/]{2}|\/)/.test(p);
}
