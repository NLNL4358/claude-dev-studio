/**
 * 로그 연결(폴더) 라이브 구독 / 단발 조회 / 모달 [연결 테스트] 서비스 (Phase 25-B-folder).
 *
 * 모델:
 * - 1 연결 = 1 폴더 (로컬 또는 SSH). 안에 여러 파일.
 * - 좌측 트리는 폴더 watcher가 'files' emit으로 라이브 갱신.
 * - 우측 본문은 사용자가 좌측에서 클릭한 단일 활성 파일을 LogWatcher/LogSshWatcher로 tail.
 *
 * 다중 BrowserWindow에서 같은 폴더/파일 구독 시 각 watcher 1개만 띄움 (참조 카운트).
 *
 * 비범위(v2):
 * - 다중 활성 파일 동시 tail
 * - 자동 회전 시 활성 파일 자동 전환
 * - 5000 라인 cap 초과 페이지네이션
 */

import fs from 'node:fs';
import readline from 'node:readline';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { BrowserWindow } from 'electron';
import type {
  LogEntry,
  LogFile,
  LogAnalyzeResult,
  LogTestResult,
  LogSource,
  SshAuthMethod
} from '@shared/types';
import type { LogSourceRepo } from '@main/db/repos/logSourceRepo';
import { getLogSshPassword } from '@main/security/credentials';
import { LogWatcher } from './logWatcher';
import { LogSshWatcher, sshTailFileOnce } from './logSshWatcher';
import { FolderWatcher } from './folderWatcher';
import { SshFolderWatcher, sshTestFolder } from './sshFolderWatcher';
import { analyzeLocalFile } from './analyzeFile';
import { analyzeSshFile } from './sshAnalyzeFile';
import { buildFilePatternMatcher, isHiddenName } from './filePattern';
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
const BACKLOG_LINES = 200;

// ── 폴더 watcher (좌측 파일 목록 라이브) ───────────────────

interface FolderSubscription {
  watcher: FolderWatcher | SshFolderWatcher;
  subscribers: Set<number>; // BrowserWindow.id
  lastFiles: LogFile[];
}

const folderSubs = new Map<string, FolderSubscription>(); // key: sourceId

// ── 활성 파일 stream (우측 라이브 tail) ─────────────────────

interface FileStream {
  watcher: LogWatcher | LogSshWatcher;
  subscribers: Set<number>;
  recentBuffer: LogEntry[];
  pendingBatch: LogEntry[];
  flushTimer: NodeJS.Timeout | null;
  /** 우측에 보내는 이벤트 식별용 */
  sourceId: string;
  fileName: string;
}

const fileStreams = new Map<string, FileStream>(); // key: `${sourceId}::${fileName}`

function fileStreamKey(sourceId: string, fileName: string): string {
  return `${sourceId}::${fileName}`;
}

let repo: LogSourceRepo | null = null;
export function setLogSourceRepo(r: LogSourceRepo): void {
  repo = r;
}
function getRepo(): LogSourceRepo {
  if (!repo) throw new Error('logService: LogSourceRepo가 주입되지 않았습니다.');
  return repo;
}

function getSource(sourceId: string): LogSource {
  const s = getRepo().findById(sourceId);
  if (!s) throw new Error('로그 연결을 찾을 수 없습니다.');
  return s;
}

// ── 폴더 구독 ────────────────────────────────────────────

export async function subscribeFolder(sourceId: string, windowId: number): Promise<LogFile[]> {
  let sub = folderSubs.get(sourceId);
  if (!sub) {
    const source = getSource(sourceId);
    const watcher = await createFolderWatcher(sourceId, source);
    // subscribers를 watcher.start() 전에 등록 — 첫 'files' emit가 broadcast로 전달되도록
    sub = { watcher, subscribers: new Set([windowId]), lastFiles: [] };
    folderSubs.set(sourceId, sub);
    watcher.on('files', (files) => {
      sub!.lastFiles = files;
      console.log(`[logService] folder ${sourceId} files emit: ${files.length}`);
      broadcastFolder(sourceId, 'log:folder-changed', files);
    });
    watcher.on('error', (err) => {
      console.error(`[logService] folder ${sourceId} error:`, err.message);
      broadcastFolder(sourceId, 'log:error', err.message);
    });
    try {
      sub.lastFiles = await watcher.start();
      console.log(
        `[logService] subscribeFolder ${sourceId} started, initial files: ${sub.lastFiles.length}`
      );
    } catch (err) {
      console.error(`[logService] subscribeFolder ${sourceId} start failed:`, err);
      folderSubs.delete(sourceId);
      watcher.stop();
      throw err;
    }
  } else {
    sub.subscribers.add(windowId);
  }
  return sub.lastFiles.slice();
}

export function unsubscribeFolder(sourceId: string, windowId: number): void {
  const sub = folderSubs.get(sourceId);
  if (!sub) return;
  sub.subscribers.delete(windowId);
  if (sub.subscribers.size === 0) {
    sub.watcher.stop();
    folderSubs.delete(sourceId);
  }
}

async function createFolderWatcher(
  sourceId: string,
  source: LogSource
): Promise<FolderWatcher | SshFolderWatcher> {
  if (source.sourceType === 'local_file') {
    if (!source.folderPath) throw new Error('폴더 경로가 비어 있습니다.');
    return new FolderWatcher(source.folderPath, source.filePattern ?? '');
  }
  if (source.sourceType === 'ssh_tail') {
    if (
      !source.sshHost ||
      !source.sshUser ||
      !source.remoteFolderPath ||
      !source.sshAuthMethod
    ) {
      throw new Error('SSH 연결 정보가 불완전합니다 (host/user/folder/auth).');
    }
    const password = await getLogSshPassword(sourceId);
    if (source.sshAuthMethod === 'password' && !password) {
      throw new Error('SSH 비밀번호가 keytar에 저장되어 있지 않습니다.');
    }
    return new SshFolderWatcher({
      host: source.sshHost,
      port: source.sshPort ?? 22,
      username: source.sshUser,
      password: password ?? undefined,
      privateKeyPath: source.sshKeyPath ?? undefined,
      authMethod: source.sshAuthMethod,
      remoteFolder: source.remoteFolderPath,
      filePattern: source.filePattern ?? ''
    });
  }
  throw new Error('이 연결 타입은 아직 지원되지 않습니다.');
}

function broadcastFolder(sourceId: string, channel: string, payload: unknown): void {
  const sub = folderSubs.get(sourceId);
  if (!sub) return;
  for (const winId of sub.subscribers) {
    const win = BrowserWindow.fromId(winId);
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, sourceId, payload);
    }
  }
}

// ── 활성 파일 구독 ────────────────────────────────────────

export async function subscribeFile(
  sourceId: string,
  fileName: string,
  windowId: number
): Promise<LogEntry[]> {
  validateFileName(fileName);
  const key = fileStreamKey(sourceId, fileName);
  let stream = fileStreams.get(key);
  if (!stream) {
    const source = getSource(sourceId);
    if (source.sourceType === 'local_file') {
      stream = await createLocalFileStream(sourceId, source, fileName);
    } else if (source.sourceType === 'ssh_tail') {
      stream = await createSshFileStream(sourceId, source, fileName);
    } else {
      throw new Error('이 연결 타입은 아직 지원되지 않습니다.');
    }
    fileStreams.set(key, stream);
  }
  stream.subscribers.add(windowId);
  return stream.recentBuffer.slice();
}

export function unsubscribeFile(sourceId: string, fileName: string, windowId: number): void {
  const key = fileStreamKey(sourceId, fileName);
  const stream = fileStreams.get(key);
  if (!stream) return;
  stream.subscribers.delete(windowId);
  if (stream.subscribers.size === 0) {
    if (stream.flushTimer) clearTimeout(stream.flushTimer);
    stream.watcher.stop();
    fileStreams.delete(key);
  }
}

async function createLocalFileStream(
  sourceId: string,
  source: LogSource,
  fileName: string
): Promise<FileStream> {
  if (!source.folderPath) throw new Error('폴더 경로가 비어 있습니다.');
  const filePath = path.join(source.folderPath, fileName);
  let initial: LogEntry[] = [];
  try {
    const rawLines = await readLastNLines(
      filePath,
      source.encoding as BufferEncoding,
      BACKLOG_LINES
    );
    initial = parseRawLines(rawLines);
  } catch {
    /* 빈 backlog로 진행 */
  }
  const startSeq = initial.length > 0 ? initial[initial.length - 1].seq : 0;
  const watcher = new LogWatcher(filePath, source.encoding as BufferEncoding, startSeq);
  const stream: FileStream = {
    watcher,
    subscribers: new Set(),
    recentBuffer: initial.slice(),
    pendingBatch: [],
    flushTimer: null,
    sourceId,
    fileName
  };
  wireFileWatcher(stream, watcher);
  watcher.start();
  return stream;
}

async function createSshFileStream(
  sourceId: string,
  source: LogSource,
  fileName: string
): Promise<FileStream> {
  if (
    !source.sshHost ||
    !source.sshUser ||
    !source.remoteFolderPath ||
    !source.sshAuthMethod
  ) {
    throw new Error('SSH 연결 정보가 불완전합니다 (host/user/folder/auth).');
  }
  const password = await getLogSshPassword(sourceId);
  if (source.sshAuthMethod === 'password' && !password) {
    throw new Error('SSH 비밀번호가 keytar에 저장되어 있지 않습니다.');
  }
  const remotePath = source.remoteFolderPath.replace(/\/$/, '') + '/' + fileName;
  const watcher = new LogSshWatcher({
    host: source.sshHost,
    port: source.sshPort ?? 22,
    username: source.sshUser,
    password: password ?? undefined,
    privateKeyPath: source.sshKeyPath ?? undefined,
    authMethod: source.sshAuthMethod,
    remotePath,
    initialLines: BACKLOG_LINES,
    startSeq: 0
  });
  const stream: FileStream = {
    watcher,
    subscribers: new Set(),
    recentBuffer: [],
    pendingBatch: [],
    flushTimer: null,
    sourceId,
    fileName
  };
  wireFileWatcher(stream, watcher);
  await watcher.start();
  return stream;
}

function wireFileWatcher(
  stream: FileStream,
  watcher: LogWatcher | LogSshWatcher
): void {
  watcher.on('entry', (entry) => {
    stream.recentBuffer.push(entry);
    if (stream.recentBuffer.length > MAX_BUFFER) {
      stream.recentBuffer.splice(0, stream.recentBuffer.length - MAX_BUFFER);
    }
    stream.pendingBatch.push(entry);
    if (!stream.flushTimer) {
      stream.flushTimer = setTimeout(() => flushFileBatch(stream), STREAM_BATCH_MS);
    }
  });
  watcher.on('error', (err) => {
    broadcastFileEvent(stream, 'log:error', err.message);
  });
  watcher.on('truncated', () => {
    stream.recentBuffer = [];
    broadcastFileEvent(stream, 'log:error', '__TRUNCATED__');
  });
}

function flushFileBatch(stream: FileStream): void {
  if (stream.pendingBatch.length === 0) {
    stream.flushTimer = null;
    return;
  }
  const batch = stream.pendingBatch.splice(0);
  stream.flushTimer = null;
  for (const winId of stream.subscribers) {
    const win = BrowserWindow.fromId(winId);
    if (win && !win.isDestroyed()) {
      win.webContents.send('log:stream', stream.sourceId, stream.fileName, batch);
    }
  }
}

function broadcastFileEvent(
  stream: FileStream,
  channel: string,
  payload: unknown
): void {
  for (const winId of stream.subscribers) {
    const win = BrowserWindow.fromId(winId);
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, stream.sourceId, stream.fileName, payload);
    }
  }
}

// ── 정리 ────────────────────────────────────────────────

/** 소스 삭제 시 활성 폴더/파일 구독 모두 정리 */
export function dropSource(sourceId: string): void {
  const sub = folderSubs.get(sourceId);
  if (sub) {
    sub.watcher.stop();
    folderSubs.delete(sourceId);
  }
  for (const [key, stream] of [...fileStreams.entries()]) {
    if (stream.sourceId !== sourceId) continue;
    if (stream.flushTimer) clearTimeout(stream.flushTimer);
    stream.watcher.stop();
    fileStreams.delete(key);
  }
}

export function closeAllWatchers(): void {
  for (const [, sub] of folderSubs) sub.watcher.stop();
  folderSubs.clear();
  for (const [, stream] of fileStreams) {
    if (stream.flushTimer) clearTimeout(stream.flushTimer);
    stream.watcher.stop();
  }
  fileStreams.clear();
}

// ── 단발 조회 (구독 안 함, Claude MCP 도구용) ───────────

/** 폴더 안 파일 목록 (단발). 라이브 구독 중이면 lastFiles 재사용. */
export async function listFiles(sourceId: string): Promise<LogFile[]> {
  const sub = folderSubs.get(sourceId);
  if (sub && sub.lastFiles.length > 0) {
    return sub.lastFiles.slice();
  }
  const source = getSource(sourceId);
  if (source.sourceType === 'local_file') {
    if (!source.folderPath) throw new Error('폴더 경로가 비어 있습니다.');
    const w = new FolderWatcher(source.folderPath, source.filePattern ?? '');
    try {
      return await w.scan();
    } finally {
      w.stop();
    }
  }
  if (source.sourceType === 'ssh_tail') {
    if (
      !source.sshHost ||
      !source.sshUser ||
      !source.remoteFolderPath ||
      !source.sshAuthMethod
    ) {
      throw new Error('SSH 연결 정보가 불완전합니다.');
    }
    const password = await getLogSshPassword(sourceId);
    if (source.sshAuthMethod === 'password' && !password) {
      throw new Error('SSH 비밀번호가 keytar에 저장되어 있지 않습니다.');
    }
    const w = new SshFolderWatcher({
      host: source.sshHost,
      port: source.sshPort ?? 22,
      username: source.sshUser,
      password: password ?? undefined,
      privateKeyPath: source.sshKeyPath ?? undefined,
      authMethod: source.sshAuthMethod,
      remoteFolder: source.remoteFolderPath,
      filePattern: source.filePattern ?? ''
    });
    try {
      return await w.start();
    } finally {
      w.stop();
    }
  }
  throw new Error('이 연결 타입은 아직 지원되지 않습니다.');
}

export async function tailFile(
  sourceId: string,
  fileName: string,
  lastN = 100
): Promise<LogEntry[]> {
  validateFileName(fileName);
  const key = fileStreamKey(sourceId, fileName);
  const stream = fileStreams.get(key);
  if (stream && stream.recentBuffer.length >= lastN) {
    return stream.recentBuffer.slice(-lastN);
  }
  const source = getSource(sourceId);
  if (source.sourceType === 'local_file') {
    if (!source.folderPath) throw new Error('폴더 경로가 비어 있습니다.');
    const filePath = path.join(source.folderPath, fileName);
    const lines = await readLastNLines(filePath, source.encoding as BufferEncoding, lastN);
    return parseRawLines(lines);
  }
  if (source.sourceType === 'ssh_tail') {
    if (
      !source.sshHost ||
      !source.sshUser ||
      !source.remoteFolderPath ||
      !source.sshAuthMethod
    ) {
      throw new Error('SSH 연결 정보가 불완전합니다.');
    }
    const password = await getLogSshPassword(sourceId);
    if (source.sshAuthMethod === 'password' && !password) {
      throw new Error('SSH 비밀번호가 keytar에 저장되어 있지 않습니다.');
    }
    const remotePath = source.remoteFolderPath.replace(/\/$/, '') + '/' + fileName;
    const lines = await sshTailFileOnce({
      host: source.sshHost,
      port: source.sshPort ?? 22,
      username: source.sshUser,
      password: password ?? undefined,
      privateKeyPath: source.sshKeyPath ?? undefined,
      authMethod: source.sshAuthMethod,
      remotePath,
      lastN
    });
    return parseRawLines(lines);
  }
  throw new Error('이 연결 타입은 아직 지원되지 않습니다.');
}

export async function searchFile(
  sourceId: string,
  fileName: string,
  pattern: string,
  lastN = 1000
): Promise<LogEntry[]> {
  const re = new RegExp(pattern, 'i');
  const haystack = await tailFile(sourceId, fileName, lastN);
  return haystack.filter((e) => re.test(e.line));
}

export async function getAroundFile(
  sourceId: string,
  fileName: string,
  seq: number,
  window = 5
): Promise<LogEntry[]> {
  validateFileName(fileName);
  const key = fileStreamKey(sourceId, fileName);
  const stream = fileStreams.get(key);
  const buf = stream?.recentBuffer ?? (await tailFile(sourceId, fileName, 5000));
  const idx = buf.findIndex((e) => e.seq === seq);
  if (idx < 0) return [];
  return buf.slice(Math.max(0, idx - window), Math.min(buf.length, idx + window + 1));
}

// ── 통합 분석 (Phase 27 — log_analyze) ──────────────

/**
 * 파일 전체 1패스 스캔 → 레벨 카운트 / 시간 히스토그램 / ERROR·WARN 그룹화.
 * raw 라인은 group 당 stack trace 5줄만 포함 → 응답 보통 ~50KB 이하.
 *
 * 22GB 파일도 토큰 비용은 일정. 단 스캔 자체에 1~2분 (서버 디스크 IO 한계).
 */
export async function analyzeFile(
  sourceId: string,
  fileName: string
): Promise<LogAnalyzeResult> {
  validateFileName(fileName);
  const source = getSource(sourceId);
  if (source.sourceType === 'local_file') {
    if (!source.folderPath) throw new Error('폴더 경로가 비어 있습니다.');
    const filePath = path.join(source.folderPath, fileName);
    return analyzeLocalFile(filePath, source.encoding as BufferEncoding);
  }
  if (source.sourceType === 'ssh_tail') {
    if (
      !source.sshHost ||
      !source.sshUser ||
      !source.remoteFolderPath ||
      !source.sshAuthMethod
    ) {
      throw new Error('SSH 연결 정보가 불완전합니다.');
    }
    const password = await getLogSshPassword(sourceId);
    if (source.sshAuthMethod === 'password' && !password) {
      throw new Error('SSH 비밀번호가 keytar에 저장되어 있지 않습니다.');
    }
    const remotePath = source.remoteFolderPath.replace(/\/$/, '') + '/' + fileName;
    return analyzeSshFile({
      host: source.sshHost,
      port: source.sshPort ?? 22,
      username: source.sshUser,
      password: password ?? undefined,
      privateKeyPath: source.sshKeyPath ?? undefined,
      authMethod: source.sshAuthMethod,
      remotePath,
      fileName
    });
  }
  throw new Error('이 연결 타입은 아직 지원되지 않습니다.');
}

// ── 모달 [연결 테스트] ────────────────────────────────

/** 로컬 폴더 검증 + 파일 목록 + 가장 최근 파일 미리보기 */
export async function testFolderSource(
  folderPath: string,
  filePattern: string,
  encoding: BufferEncoding
): Promise<LogTestResult> {
  if (!folderPath) return { ok: false, error: '폴더 경로가 비어 있습니다.' };
  if (!isAbsolutePath(folderPath)) {
    return { ok: false, error: '절대 경로만 허용됩니다.' };
  }
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(folderPath);
  } catch {
    return { ok: false, error: '폴더를 찾을 수 없거나 읽을 수 없습니다.' };
  }
  if (!stat.isDirectory()) {
    return { ok: false, error: '폴더가 아닙니다.' };
  }
  const match = buildFilePatternMatcher(filePattern);
  let names: string[];
  try {
    names = await fsp.readdir(folderPath);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
  const files: LogFile[] = [];
  for (const name of names) {
    if (isHiddenName(name)) continue;
    if (!match(name)) continue;
    try {
      const st = await fsp.stat(path.join(folderPath, name));
      if (!st.isFile()) continue;
      files.push({ name, size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      /* 무시 */
    }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (files.length === 0) {
    return { ok: true, files: [] };
  }
  const newest = files[0];
  let preview: string[] = [];
  try {
    preview = await readLastNLines(
      path.join(folderPath, newest.name),
      encoding,
      PREVIEW_LINES
    );
  } catch {
    /* 미리보기 실패는 무시 */
  }
  const detected = inferPatternsFromSample(preview);
  const sampleParsed = preview.length > 0 ? parseRawLines([preview[0]])[0] : undefined;
  return {
    ok: true,
    fileSize: newest.size,
    preview,
    detected,
    sampleParsed,
    files,
    previewFile: newest.name
  };
}

/** SSH 폴더 검증 + 파일 목록 + 가장 최근 파일 미리보기 */
export async function testSshFolderSource(opts: {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKeyPath?: string;
  authMethod: SshAuthMethod;
  remoteFolder: string;
  filePattern: string;
}): Promise<LogTestResult> {
  if (!opts.host || !opts.username || !opts.remoteFolder) {
    return { ok: false, error: '호스트/사용자/폴더가 필요합니다.' };
  }
  const r = await sshTestFolder(opts);
  if (!r.ok) return { ok: false, error: r.error };
  const preview = r.preview ?? [];
  const detected = inferPatternsFromSample(preview);
  const sampleParsed = preview.length > 0 ? parseRawLines([preview[0]])[0] : undefined;
  return {
    ok: true,
    files: r.files,
    preview,
    previewFile: r.previewFile,
    detected,
    sampleParsed
  };
}

// ── 헬퍼 ────────────────────────────────────────────────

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
  return /^([a-zA-Z]:[\\/]|[\\/]{2}|\/)/.test(p);
}

/** 보안: fileName이 path traversal/separator 포함 안 되게 검증 */
function validateFileName(fileName: string): void {
  if (!fileName) throw new Error('파일명이 비어 있습니다.');
  if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
    throw new Error('잘못된 파일명입니다.');
  }
}
