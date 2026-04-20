import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';

/**
 * Claude Code CLI 세션.
 * 04-기능상세/Claude_채팅.md 참고.
 *
 * 구현 방식 (Phase 16 시점):
 * - 인터랙티브 spawn은 stdin TTY가 아니라 자동으로 --print 모드로 fallback되어
 *   `Input must be provided either through stdin or as a prompt argument when using --print` 오류 발생.
 * - 그래서 메시지마다 `claude -p [-c] <prompt>` 단발 spawn 패턴으로 동작.
 * - `-c` (--continue): 같은 cwd의 가장 최근 대화를 자동 이어가기 → 두 번째 메시지부터 컨텍스트 유지.
 * - 첫 메시지는 -c 없이 새 세션으로 시작.
 *
 * 향후 (Phase 18+): `--input-format stream-json --output-format stream-json` 으로 long-running
 * 양방향 스트림 모드로 전환하면 매 메시지마다 spawn 비용을 줄일 수 있음.
 */

export interface ClaudeSessionEvents {
  data: (text: string) => void;
  error: (err: Error) => void;
  exit: (code: number | null) => void;
}

export class ClaudeSession extends EventEmitter {
  private currentProc: ChildProcess | null = null;
  /** "세션이 살아있다"는 논리적 플래그. 단발 spawn 모드에서는 사용자가 stop()을 부르기 전까지 true */
  private _alive = false;
  /** 첫 메시지 여부 — false가 되면 -c (--continue) 옵션 추가 */
  private firstMessage = true;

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
   * 논리적 세션 시작. 실제 CLI 호출은 send() 시점.
   * (이전 인터랙티브 spawn 대비 즉시 ready 상태)
   */
  start(): void {
    if (this._alive) return;
    this._alive = true;
    this.firstMessage = true;
  }

  /**
   * 사용자 메시지 전송. 매 호출마다 새 spawn.
   * - 첫 호출: `claude -p <text>` (새 대화)
   * - 이후 호출: `claude -p -c <text>` (같은 cwd 이전 대화 이어가기)
   */
  send(text: string): void {
    if (!this._alive) {
      this.emit('error', new Error('Claude 세션이 시작되지 않았습니다.'));
      return;
    }
    if (this.currentProc) {
      this.emit('error', new Error('이전 응답이 아직 진행 중입니다.'));
      return;
    }

    const args = ['-p'];
    if (!this.firstMessage) args.push('-c');
    args.push(text);
    this.firstMessage = false;

    const proc = spawn('claude', args, {
      cwd: this.cwd,
      env: { ...process.env, ...this.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: true,
      windowsHide: true
    });
    this.currentProc = proc;

    proc.stdout?.on('data', (chunk: Buffer) => {
      this.emit('data', chunk.toString('utf-8'));
    });

    proc.stderr?.on('data', (chunk: Buffer) => {
      // stderr는 경고/디버그성. 그대로 화면에 표시 (디버깅 도움)
      this.emit('data', chunk.toString('utf-8'));
    });

    proc.on('error', (err) => {
      this.currentProc = null;
      this.emit('error', err);
    });

    proc.on('exit', (code) => {
      this.currentProc = null;
      // 단발 spawn의 정상 종료(0)는 메시지 응답 완료를 의미. 세션은 살아있음.
      // 비정상 종료(0이 아님)일 때만 사용자에게 알림.
      if (code !== 0 && code !== null) {
        this.emit('error', new Error(`claude 응답이 비정상 종료됐습니다 (exit code ${code}).`));
      }
      // 'exit' 이벤트는 더 이상 발행하지 않음 (UI에서 매번 "세션 종료"로 보이지 않게)
    });
  }

  /**
   * 진행 중인 응답 중지. 세션 자체는 다음 send를 받을 수 있게 살려둠.
   */
  interrupt(): void {
    if (!this.currentProc) return;
    this.currentProc.kill('SIGTERM');
    setTimeout(() => {
      if (this.currentProc && !this.currentProc.killed) {
        this.currentProc.kill('SIGKILL');
      }
    }, 2000);
    this.currentProc = null;
  }

  /**
   * 세션 종료. 다음 send부터는 새 대화로 시작 (firstMessage=true).
   */
  stop(): void {
    this.interrupt();
    this._alive = false;
    this.firstMessage = true;
    // 사용자 의도 종료이므로 exit 이벤트 1회 발행 (UI에서 "세션 종료" 표시)
    this.emit('exit', 0);
  }
}
