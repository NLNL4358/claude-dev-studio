import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';

/**
 * Claude Code CLI 세션 관리.
 * 04-기능상세/Claude_채팅.md 참고.
 *
 * Claude Code CLI를 인터랙티브 모드로 spawn하여 stdin/stdout 통신.
 */

export interface ClaudeSessionEvents {
  data: (text: string) => void;
  error: (err: Error) => void;
  exit: (code: number | null) => void;
}

export class ClaudeSession extends EventEmitter {
  private proc: ChildProcess | null = null;
  private _alive = false;

  constructor(
    private readonly cwd: string,
    private readonly env?: Record<string, string>
  ) {
    super();
  }

  get alive(): boolean {
    return this._alive;
  }

  /**
   * Claude Code CLI 시작.
   * `claude` 명령이 PATH에 있어야 한다.
   */
  start(): void {
    if (this._alive) return;

    // --print 옵션 대신 인터랙티브 모드로 실행
    // 향후 CLI가 JSON 스트리밍 모드를 지원하면 전환 예정
    this.proc = spawn('claude', [], {
      cwd: this.cwd,
      env: { ...process.env, ...this.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true
    });

    this._alive = true;

    this.proc.stdout?.on('data', (chunk: Buffer) => {
      this.emit('data', chunk.toString('utf-8'));
    });

    this.proc.stderr?.on('data', (chunk: Buffer) => {
      // stderr는 로그/경고. 별도 처리 가능.
      this.emit('data', chunk.toString('utf-8'));
    });

    this.proc.on('error', (err) => {
      this._alive = false;
      this.emit('error', err);
    });

    this.proc.on('exit', (code) => {
      this._alive = false;
      this.emit('exit', code);
    });
  }

  /**
   * 사용자 입력을 CLI에 전달.
   */
  send(text: string): void {
    if (!this._alive || !this.proc?.stdin) {
      throw new Error('Claude session is not running.');
    }
    this.proc.stdin.write(text + '\n');
  }

  /**
   * 세션 종료.
   */
  stop(): void {
    if (!this.proc) return;
    this._alive = false;
    this.proc.stdin?.end();
    this.proc.kill('SIGTERM');
    setTimeout(() => {
      if (this.proc && !this.proc.killed) {
        this.proc.kill('SIGKILL');
      }
    }, 2000);
    this.proc = null;
  }
}
