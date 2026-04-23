/**
 * 원격 SSH tail watcher (Phase 25-B).
 *
 * 동작:
 * - ssh2.Client로 SSH 연결
 * - exec(`tail -n 200 -F <path>`) — backlog 200줄 + 라이브 follow
 * - stdout 라인을 같은 patternDetector + LogEntry로 변환 → emit('entry')
 * - keepalive로 끊김 방지 (30초)
 * - 끊기면 자동 재연결 (5초 후 1회 재시도)
 *
 * 비범위 (v2):
 * - Windows 원격 (PowerShell Get-Content -Wait) — tail -F 가정
 * - bastion 점프 호스트
 * - ssh-agent / OpenSSH config
 */

import { EventEmitter } from 'node:events';
import { Client, type ConnectConfig, type ClientChannel } from 'ssh2';
import { promises as fsp } from 'node:fs';
import type { LogEntry } from '@shared/types';
import { detectLevel, detectTimestamp, isContinuationLine } from './patternDetector';

export interface LogSshWatcherEvents {
  entry: (entry: LogEntry) => void;
  error: (err: Error) => void;
  truncated: () => void;
}

export interface LogSshWatcherOpts {
  host: string;
  port: number;
  username: string;
  /** 비번 또는 키 passphrase. 'password' 인증 시 비번. 'key' 인증 시 passphrase (선택). */
  password?: string;
  /** 'key' 인증 시 키 파일 절대 경로 */
  privateKeyPath?: string;
  authMethod: 'password' | 'key';
  remotePath: string;
  /** backlog 라인 수 (tail -n) */
  initialLines?: number;
  startSeq?: number;
}

const RECONNECT_DELAY_MS = 5000;
const KEEPALIVE_MS = 30000;

export declare interface LogSshWatcher {
  on<K extends keyof LogSshWatcherEvents>(event: K, listener: LogSshWatcherEvents[K]): this;
  emit<K extends keyof LogSshWatcherEvents>(
    event: K,
    ...args: Parameters<LogSshWatcherEvents[K]>
  ): boolean;
}

export class LogSshWatcher extends EventEmitter {
  private client: Client | null = null;
  private stream: ClientChannel | null = null;
  private buffer = '';
  private seq = 0;
  private pendingEntry: LogEntry | null = null;
  private stopped = false;
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor(private readonly opts: LogSshWatcherOpts) {
    super();
    this.seq = opts.startSeq ?? 0;
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.stream) {
      try {
        this.stream.close();
      } catch {
        /* noop */
      }
      this.stream = null;
    }
    if (this.client) {
      try {
        this.client.end();
      } catch {
        /* noop */
      }
      this.client = null;
    }
    this.flushPending();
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
      if (this.opts.password) {
        cfg.passphrase = this.opts.password;
      }
    } else {
      if (!this.opts.password) {
        this.emit('error', new Error('SSH 비밀번호가 필요합니다.'));
        return;
      }
      cfg.password = this.opts.password;
    }

    const client = new Client();
    this.client = client;

    client.on('ready', () => {
      const tailCmd = `tail -n ${this.opts.initialLines ?? 200} -F ${shellQuote(this.opts.remotePath)}`;
      client.exec(tailCmd, (err, stream) => {
        if (err) {
          this.emit('error', err);
          return;
        }
        this.stream = stream;
        stream.on('data', (chunk: Buffer) => this.handleChunk(chunk.toString('utf-8')));
        stream.stderr.on('data', (chunk: Buffer) => {
          const msg = chunk.toString('utf-8').trim();
          // tail의 "file truncated" 메시지 감지
          if (msg.includes('truncated') || msg.includes('잘렸습니다')) {
            this.emit('truncated');
          }
        });
        stream.on('close', () => {
          this.stream = null;
          this.scheduleReconnect();
        });
      });
    });

    client.on('error', (err) => {
      this.emit('error', err);
      this.scheduleReconnect();
    });

    client.on('close', () => {
      this.client = null;
      this.scheduleReconnect();
    });

    try {
      client.connect(cfg);
    } catch (err) {
      this.emit('error', err as Error);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, RECONNECT_DELAY_MS);
  }

  private handleChunk(text: string): void {
    this.buffer += text;
    let nl = this.buffer.indexOf('\n');
    while (nl >= 0) {
      const line = this.buffer.slice(0, nl).replace(/\r$/, '');
      this.buffer = this.buffer.slice(nl + 1);
      this.handleLine(line);
      nl = this.buffer.indexOf('\n');
    }
  }

  private handleLine(line: string): void {
    if (isContinuationLine(line) && this.pendingEntry) {
      this.pendingEntry.line += '\n' + line;
      return;
    }
    this.flushPending();
    this.pendingEntry = this.makeEntry(line);
  }

  private makeEntry(line: string): LogEntry {
    const ts = detectTimestamp(line);
    const level = detectLevel(line);
    return {
      seq: ++this.seq,
      line,
      receivedAt: Date.now(),
      parsedTs: ts?.iso,
      level
    };
  }

  private flushPending(): void {
    if (this.pendingEntry) {
      this.emit('entry', this.pendingEntry);
      this.pendingEntry = null;
    }
  }
}

/**
 * 원격 SSH 연결 검증 + 마지막 5줄 미리보기 (모달 [연결 테스트]용).
 * tail -F 가 아닌 head/tail 단발 명령.
 */
export async function sshTestConnection(opts: {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKeyPath?: string;
  authMethod: 'password' | 'key';
  remotePath: string;
}): Promise<{
  ok: boolean;
  error?: string;
  preview?: string[];
  fileSize?: number;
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

  return new Promise((resolve) => {
    const client = new Client();
    let resolved = false;
    const finish = (result: Awaited<ReturnType<typeof sshTestConnection>>): void => {
      if (resolved) return;
      resolved = true;
      try {
        client.end();
      } catch {
        /* noop */
      }
      resolve(result);
    };

    client.on('ready', () => {
      // 1. stat (파일 크기) — wc -c
      const sizeCmd = `wc -c < ${shellQuote(opts.remotePath)} 2>/dev/null || echo -1`;
      const previewCmd = `tail -n 5 ${shellQuote(opts.remotePath)} 2>/dev/null`;
      client.exec(`${sizeCmd}; echo '---PREVIEW---'; ${previewCmd}`, (err, stream) => {
        if (err) {
          finish({ ok: false, error: err.message });
          return;
        }
        let out = '';
        let errOut = '';
        stream.on('data', (chunk: Buffer) => (out += chunk.toString('utf-8')));
        stream.stderr.on('data', (chunk: Buffer) => (errOut += chunk.toString('utf-8')));
        stream.on('close', () => {
          const [sizeStr, previewBlock] = out.split('---PREVIEW---');
          const size = Number(sizeStr.trim());
          if (size < 0) {
            finish({
              ok: false,
              error: `원격 파일을 찾을 수 없거나 읽을 수 없습니다: ${opts.remotePath}`
            });
            return;
          }
          const preview = (previewBlock ?? '')
            .split('\n')
            .map((l) => l.replace(/\r$/, ''))
            .filter((l) => l.length > 0)
            .slice(-5);
          finish({ ok: true, fileSize: size, preview });
          if (errOut.trim()) {
            // stderr가 있어도 ok이면 진행 (경고만 콘솔에)
            console.warn('[ssh-test] stderr:', errOut);
          }
        });
      });
    });

    client.on('error', (err) => {
      finish({ ok: false, error: err.message });
    });

    try {
      client.connect(cfg);
    } catch (err) {
      finish({ ok: false, error: (err as Error).message });
    }

    // 안전: 30초 타임아웃
    setTimeout(() => finish({ ok: false, error: 'SSH 연결 타임아웃' }), 30000);
  });
}

/** 원격 경로 shell quoting (single-quote escape) */
function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * SSH 단발 tail — 원격 파일의 마지막 N줄을 raw 문자열 배열로 반환 (구독 안 함).
 * Claude MCP 도구의 log_tail/search/get_around에서 사용 (SSH 폴더 모델).
 *
 * 매 호출마다 새 SSH 연결을 만들고 tail -n N 실행 후 종료. 빠른 단발 분석용.
 */
export async function sshTailFileOnce(opts: {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKeyPath?: string;
  authMethod: 'password' | 'key';
  remotePath: string;
  lastN: number;
}): Promise<string[]> {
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

  return new Promise((resolve, reject) => {
    const client = new Client();
    let settled = false;
    const finish = (err: Error | null, lines?: string[]): void => {
      if (settled) return;
      settled = true;
      try {
        client.end();
      } catch {
        /* noop */
      }
      if (err) reject(err);
      else resolve(lines ?? []);
    };

    client.on('ready', () => {
      const cmd = `tail -n ${opts.lastN} ${shellQuote(opts.remotePath)}`;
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
            finish(new Error(errOut.trim() || `tail 실패 (exit ${code})`));
            return;
          }
          const lines = out
            .split('\n')
            .map((l) => l.replace(/\r$/, ''))
            // 마지막 빈 줄 제거 (tail 출력 끝에 보통 \n 하나 있음)
            .filter((l, i, arr) => !(i === arr.length - 1 && l.length === 0));
          finish(null, lines);
        });
      });
    });

    client.on('error', (err) => finish(err));

    try {
      client.connect(cfg);
    } catch (err) {
      finish(err as Error);
    }

    setTimeout(() => finish(new Error('SSH 단발 tail 타임아웃 (30초)')), 30000);
  });
}
