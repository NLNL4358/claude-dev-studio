/**
 * SSH 원격 폴더의 파일 목록 polling watcher (Phase 25-B-folder).
 *
 * 동작:
 * - SSH 연결 (ssh2.Client) → 5초마다 `ls -la --time-style=+%s` 실행 → LogFile[] 파싱
 * - filePattern 매칭 + 숨김 파일 제외는 클라이언트 측에서 적용 (로컬 watcher와 동일 정책)
 * - 변경 감지 시 'files' emit
 * - 끊기면 자동 재연결 (5초)
 *
 * 비범위(v2):
 * - inotifywait 기반 실시간 감지
 * - 서브폴더 재귀
 */

import { EventEmitter } from 'node:events';
import { Client, type ConnectConfig } from 'ssh2';
import { promises as fsp } from 'node:fs';
import type { LogFile, SshAuthMethod } from '@shared/types';
import { buildFilePatternMatcher, isHiddenName } from './filePattern';

export interface SshFolderWatcherEvents {
  files: (files: LogFile[]) => void;
  error: (err: Error) => void;
}

export interface SshFolderWatcherOpts {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKeyPath?: string;
  authMethod: SshAuthMethod;
  remoteFolder: string;
  filePattern: string;
}

export declare interface SshFolderWatcher {
  on<K extends keyof SshFolderWatcherEvents>(
    event: K,
    listener: SshFolderWatcherEvents[K]
  ): this;
  emit<K extends keyof SshFolderWatcherEvents>(
    event: K,
    ...args: Parameters<SshFolderWatcherEvents[K]>
  ): boolean;
}

const POLL_INTERVAL_MS = 5000;
const RECONNECT_DELAY_MS = 5000;
const KEEPALIVE_MS = 30000;

export class SshFolderWatcher extends EventEmitter {
  private client: Client | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private match: (name: string) => boolean;
  private lastSnapshot = new Map<string, { size: number; mtimeMs: number }>();
  private stopped = false;
  private isScanning = false;
  private connected = false;

  constructor(private readonly opts: SshFolderWatcherOpts) {
    super();
    this.match = buildFilePatternMatcher(opts.filePattern);
  }

  async start(): Promise<LogFile[]> {
    this.stopped = false;
    await this.connect();
    this.pollTimer = setInterval(() => {
      void this.scan();
    }, POLL_INTERVAL_MS);
    return this.scan();
  }

  stop(): void {
    this.stopped = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.client) {
      try {
        this.client.end();
      } catch {
        /* noop */
      }
      this.client = null;
    }
    this.connected = false;
  }

  async scan(): Promise<LogFile[]> {
    if (this.stopped) return this.snapshotToFiles();
    if (!this.connected) {
      console.warn('[sshFolderWatcher] scan called but not connected');
      return this.snapshotToFiles();
    }
    if (this.isScanning) return this.snapshotToFiles();
    this.isScanning = true;
    const wasFirstScan = this.lastSnapshot.size === 0;
    try {
      const files = await runLsScan(
        this.client!,
        this.opts.remoteFolder,
        this.match
      );
      const next = new Map<string, { size: number; mtimeMs: number }>();
      for (const f of files) next.set(f.name, { size: f.size, mtimeMs: f.mtimeMs });
      const changed = wasFirstScan || !mapsEqual(this.lastSnapshot, next);
      this.lastSnapshot = next;
      const out = this.snapshotToFiles();
      if (changed) this.emit('files', out);
      return out;
    } catch (err) {
      this.emit('error', err as Error);
      return this.snapshotToFiles();
    } finally {
      this.isScanning = false;
    }
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const cfg: ConnectConfig = {
      host: this.opts.host,
      port: this.opts.port,
      username: this.opts.username,
      readyTimeout: 15000,
      keepaliveInterval: KEEPALIVE_MS,
      keepaliveCountMax: 3
    };
    if (this.opts.authMethod === 'key') {
      if (!this.opts.privateKeyPath) {
        this.emit('error', new Error('SSH 키 파일 경로가 필요합니다.'));
        return;
      }
      try {
        cfg.privateKey = await fsp.readFile(this.opts.privateKeyPath);
      } catch (err) {
        this.emit('error', new Error(`SSH 키 파일을 읽을 수 없습니다: ${(err as Error).message}`));
        return;
      }
      if (this.opts.password) cfg.passphrase = this.opts.password;
    } else {
      if (!this.opts.password) {
        this.emit('error', new Error('SSH 비밀번호가 필요합니다.'));
        return;
      }
      cfg.password = this.opts.password;
    }

    return new Promise((resolve) => {
      const client = new Client();
      this.client = client;
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };

      client.on('ready', () => {
        this.connected = true;
        finish();
      });

      client.on('error', (err) => {
        this.connected = false;
        this.emit('error', err);
        this.scheduleReconnect();
        finish();
      });

      client.on('close', () => {
        this.connected = false;
        this.client = null;
        this.scheduleReconnect();
        finish();
      });

      try {
        client.connect(cfg);
      } catch (err) {
        this.emit('error', err as Error);
        this.scheduleReconnect();
        finish();
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, RECONNECT_DELAY_MS);
  }

  private snapshotToFiles(): LogFile[] {
    return [...this.lastSnapshot.entries()]
      .map(([name, meta]) => ({ name, size: meta.size, mtimeMs: meta.mtimeMs }))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  }
}

/** 원격 ls -la --time-style=+%s 실행해서 파일 목록 파싱. */
async function runLsScan(
  client: Client,
  remoteFolder: string,
  match: (name: string) => boolean
): Promise<LogFile[]> {
  // --time-style=+%s 는 mtime을 epoch 초로 출력 → ms로 변환
  const cmd = `ls -la --time-style=+%s ${shellQuote(remoteFolder)}`;
  const output = await execCapture(client, cmd);
  return parseLsOutput(output, match);
}

function execCapture(client: Client, cmd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    client.exec(cmd, (err, stream) => {
      if (err) {
        reject(err);
        return;
      }
      let out = '';
      let errOut = '';
      stream.on('data', (chunk: Buffer) => (out += chunk.toString('utf-8')));
      stream.stderr.on('data', (chunk: Buffer) => (errOut += chunk.toString('utf-8')));
      stream.on('close', (code: number) => {
        if (code !== 0 && !out) {
          reject(new Error(errOut.trim() || `ls 실패 (exit ${code})`));
          return;
        }
        resolve(out);
      });
    });
  });
}

/**
 * GNU ls -la --time-style=+%s 출력 파싱.
 * 예: -rw-r--r-- 1 user user 12345 1745390123 catalina.2026-04-23.log
 *     drwxr-xr-x ... 디렉토리 (- 시작이 아닌 것은 파일이 아님)
 * 첫 줄 'total NN' 무시.
 */
export function parseLsOutput(output: string, match: (name: string) => boolean): LogFile[] {
  const out: LogFile[] = [];
  for (const raw of output.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('total ')) continue;
    // perms links owner group size mtimeEpoch name [-> linkTarget]
    const m = line.match(/^([\-dlbcps])\S+\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\d+)\s+(.+)$/);
    if (!m) continue;
    const [, type, sizeStr, mtimeStr, nameRaw] = m;
    if (type !== '-') continue; // 일반 파일만
    // 심볼릭 링크 화살표 제거 ("name -> target")
    const name = nameRaw.split(' -> ')[0];
    if (isHiddenName(name)) continue;
    if (!match(name)) continue;
    out.push({
      name,
      size: Number(sizeStr),
      mtimeMs: Number(mtimeStr) * 1000
    });
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function mapsEqual(
  a: Map<string, { size: number; mtimeMs: number }>,
  b: Map<string, { size: number; mtimeMs: number }>
): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (!w || w.size !== v.size || w.mtimeMs !== v.mtimeMs) return false;
  }
  return true;
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** 모달 [연결 테스트] — SSH 폴더 검증 + 파일 목록 + 가장 최근 파일 미리보기 */
export async function sshTestFolder(opts: {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKeyPath?: string;
  authMethod: SshAuthMethod;
  remoteFolder: string;
  filePattern: string;
}): Promise<{
  ok: boolean;
  error?: string;
  files?: LogFile[];
  /** 가장 최근 mtime 파일의 마지막 5줄 (있으면) */
  preview?: string[];
  previewFile?: string;
}> {
  const cfg: ConnectConfig = {
    host: opts.host,
    port: opts.port,
    username: opts.username,
    readyTimeout: 10000
  };
  if (opts.authMethod === 'key') {
    if (!opts.privateKeyPath) return { ok: false, error: 'SSH 키 파일 경로가 필요합니다.' };
    try {
      cfg.privateKey = await fsp.readFile(opts.privateKeyPath);
    } catch (err) {
      return { ok: false, error: `SSH 키 파일을 읽을 수 없습니다: ${(err as Error).message}` };
    }
    if (opts.password) cfg.passphrase = opts.password;
  } else {
    if (!opts.password) return { ok: false, error: 'SSH 비밀번호가 필요합니다.' };
    cfg.password = opts.password;
  }
  const match = buildFilePatternMatcher(opts.filePattern);

  return new Promise((resolve) => {
    const client = new Client();
    let resolved = false;
    const finish = (
      r: Awaited<ReturnType<typeof sshTestFolder>>
    ): void => {
      if (resolved) return;
      resolved = true;
      try {
        client.end();
      } catch {
        /* noop */
      }
      resolve(r);
    };

    client.on('ready', () => {
      void (async () => {
        try {
          const lsOut = await execCapture(
            client,
            `ls -la --time-style=+%s ${shellQuote(opts.remoteFolder)} 2>&1`
          );
          if (/No such file or directory|cannot access/i.test(lsOut)) {
            finish({ ok: false, error: `원격 폴더를 찾을 수 없습니다: ${opts.remoteFolder}` });
            return;
          }
          const files = parseLsOutput(lsOut, match);
          if (files.length === 0) {
            finish({ ok: true, files: [] });
            return;
          }
          // 가장 최근 mtime 파일의 미리보기
          const newest = files[0];
          const previewCmd = `tail -n 5 ${shellQuote(opts.remoteFolder.replace(/\/$/, '') + '/' + newest.name)} 2>/dev/null`;
          const previewOut = await execCapture(client, previewCmd);
          const preview = previewOut
            .split('\n')
            .map((l) => l.replace(/\r$/, ''))
            .filter((l) => l.length > 0)
            .slice(-5);
          finish({ ok: true, files, preview, previewFile: newest.name });
        } catch (err) {
          finish({ ok: false, error: (err as Error).message });
        }
      })();
    });

    client.on('error', (err) => {
      finish({ ok: false, error: err.message });
    });

    try {
      client.connect(cfg);
    } catch (err) {
      finish({ ok: false, error: (err as Error).message });
    }

    setTimeout(() => finish({ ok: false, error: 'SSH 연결 타임아웃' }), 30000);
  });
}
