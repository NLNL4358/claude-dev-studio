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
  /** 한 응답 완료 시점에 사용량 보고 (stream-json result 메시지 기반) */
  usage: (u: { input: number; output: number; totalInput: number; totalOutput: number }) => void;
}

export interface ClaudeSessionOptions {
  /** spawn에 주입할 추가 환경변수 (예: ANTHROPIC_API_KEY) */
  env?: Record<string, string>;
  /** --add-dir 로 추가 권한 부여할 폴더들 (cwd 외 추가) */
  addDirs?: string[];
  /**
   * 시스템 프롬프트 파일 경로 (`--append-system-prompt-file=<path>`).
   * 사용자 메시지와 분리해서 옵션으로 전달해야 Claude가 시스템 컨텍스트로 인식.
   */
  appendSystemPromptFile?: string;
  /** true면 첫 메시지부터 -c (--continue) 사용 → 같은 cwd의 이전 대화 이어가기 */
  continuePrevious?: boolean;
  /** --mcp-config 로 명시할 .mcp.json 경로들 */
  mcpConfigPaths?: string[];
  /** --permission-mode 로 권한 모드 지정 (기본 'default') */
  permissionMode?: 'default' | 'acceptEdits' | 'auto' | 'bypassPermissions' | 'dontAsk' | 'plan';
}

export class ClaudeSession extends EventEmitter {
  private currentProc: ChildProcess | null = null;
  /** "세션이 살아있다"는 논리적 플래그. 단발 spawn 모드에서는 사용자가 stop()을 부르기 전까지 true */
  private _alive = false;
  /** 첫 메시지 여부 — false가 되면 -c (--continue) 옵션 추가 */
  private firstMessage = true;
  /** 누적 토큰 사용량 (세션 lifetime) */
  private totalInput = 0;
  private totalOutput = 0;
  /** stream-json 라인 누적 버퍼 (개행 단위 파싱) */
  private jsonBuf = '';

  constructor(
    private readonly cwd: string,
    private readonly options: ClaudeSessionOptions = {}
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

    const args = ['-p', '--output-format=stream-json', '--verbose'];
    // -c (--continue): 첫 메시지에도 옵션 켜져 있으면 사용 (앱 재시작 시 이어가기)
    if (this.options.continuePrevious || !this.firstMessage) {
      args.push('-c');
    }
    // --add-dir: 추가 폴더 권한 (--option=value로 합쳐 shell quoting 안전화)
    for (const dir of this.options.addDirs ?? []) {
      args.push(`--add-dir=${dir}`);
    }
    // --mcp-config: -p 모드에서 .mcp.json 자동 신뢰가 안 되므로 명시 (파일 경로만)
    for (const cfg of this.options.mcpConfigPaths ?? []) {
      args.push(`--mcp-config=${cfg}`);
    }
    // --permission-mode: MCP 도구 권한 자동 승인용 (기본 default)
    if (this.options.permissionMode) {
      args.push(`--permission-mode=${this.options.permissionMode}`);
    }
    // --append-system-prompt-file: 시스템 프롬프트는 별도 파일로 분리.
    // 사용자 메시지에 섞이지 않게 옵션으로 전달해야 Claude가 시스템 컨텍스트로 인식.
    if (this.options.appendSystemPromptFile) {
      args.push(`--append-system-prompt-file=${this.options.appendSystemPromptFile}`);
    }
    // 사용자 메시지는 stdin으로 (cmd.exe quoting 회피)
    this.firstMessage = false;

    // 디버그: spawn args 콘솔 출력 (개발 중)
    console.log('[ClaudeSession.spawn] args=', JSON.stringify(args.map((a) =>
      a.length > 100 ? a.slice(0, 100) + `...(+${a.length - 100})` : a
    )));

    const proc = spawn('claude', args, {
      cwd: this.cwd,
      env: { ...process.env, ...(this.options.env ?? {}) },
      // stdin pipe — prompt를 stdin으로 보냄 (args 길이/quoting 회피)
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      windowsHide: true
    });

    // 사용자 메시지를 stdin으로 전달 (시스템 프롬프트는 별도 파일 옵션)
    if (proc.stdin) {
      proc.stdin.write(text);
      proc.stdin.end();
    }
    this.currentProc = proc;

    proc.stdout?.on('data', (chunk: Buffer) => {
      this.processJsonChunk(chunk.toString('utf-8'));
    });

    proc.stderr?.on('data', (chunk: Buffer) => {
      // stderr는 경고/디버그성. 화면 표시 X (stream-json 모드에서는 stdout만 사용자에게).
      // 디버그 필요하면 여기 console.error 추가 가능.
      console.error('[claude stderr]', chunk.toString('utf-8'));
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
   * stream-json stdout chunk를 라인 단위로 파싱하여
   * - assistant 텍스트 chunk → emit('data', text)
   * - result 메시지의 usage → emit('usage', ...)
   */
  private processJsonChunk(chunk: string): void {
    this.jsonBuf += chunk;
    let idx: number;
    while ((idx = this.jsonBuf.indexOf('\n')) >= 0) {
      const line = this.jsonBuf.slice(0, idx).trim();
      this.jsonBuf = this.jsonBuf.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line) as Record<string, unknown>;
        this.handleStreamMessage(msg);
      } catch {
        // JSON 파싱 실패 — 그대로 표시 (예: 비-JSON 디버그 라인)
        this.emit('data', line + '\n');
      }
    }
  }

  private handleStreamMessage(msg: Record<string, unknown>): void {
    const type = msg.type as string | undefined;

    // assistant 메시지: content blocks의 text 추출
    if (type === 'assistant') {
      const message = msg.message as { content?: unknown[] } | undefined;
      const content = message?.content;
      if (Array.isArray(content)) {
        for (const block of content) {
          const b = block as { type?: string; text?: string };
          if (b.type === 'text' && typeof b.text === 'string') {
            this.emit('data', b.text);
          }
        }
      }
      return;
    }

    // result 메시지: usage 정보 + 마지막 응답 종료
    if (type === 'result') {
      const usage = msg.usage as { input_tokens?: number; output_tokens?: number } | undefined;
      const input = usage?.input_tokens ?? 0;
      const output = usage?.output_tokens ?? 0;
      this.totalInput += input;
      this.totalOutput += output;
      this.emit('usage', {
        input,
        output,
        totalInput: this.totalInput,
        totalOutput: this.totalOutput
      });
      return;
    }

    // system init / 기타 — 무시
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
