import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ClaudeStatusInfo, ClaudeVerifyAuthResult } from '@shared/types';

/**
 * Claude Code CLI 상태 감지 (FR-10.1, ADR-0005).
 *
 * 본 모듈의 책임:
 * - `claude --version`으로 설치 여부 + 버전 확인
 * - (선택) 인증 상태 ping — 사용자가 명시적으로 요청할 때만 (비용/지연 큼)
 *
 * OAuth 토큰 자체나 API 키 검증은 CLI에 위임 (ADR-0005).
 */

const execFileAsync = promisify(execFile);

/** 최소 지원 CLI 버전. 추후 결정. 현재는 검증 비활성화. */
const MIN_VERSION: string | null = null;

interface DetectOptions {
  /** spawn 환경변수 추가 주입 (예: ANTHROPIC_API_KEY) */
  env?: Record<string, string>;
  /** 인증까지 확인할지 (true면 비용 발생). 기본 false */
  verifyAuth?: boolean;
}

/**
 * Claude CLI 상태 감지. 가벼운 호출 (--version만).
 * verifyAuth=true 면 인증 ping까지 시도 (느림).
 */
export async function detectClaudeStatus(
  options: DetectOptions = {}
): Promise<ClaudeStatusInfo> {
  const checkedAt = Date.now();

  // 1) --version으로 설치 + 버전 확인
  let version: string | undefined;
  try {
    const { stdout } = await execFileAsync('claude', ['--version'], {
      env: { ...process.env, ...(options.env ?? {}) },
      timeout: 5000,
      windowsHide: true,
      shell: true // Windows에서 claude.cmd 등 PATH 처리
    });
    version = parseVersion(stdout);
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { message: string };
    const code = e.code;
    if (code === 'ENOENT' || /not (?:found|recognized)|is not recognized/i.test(e.message)) {
      return { status: 'not_installed', error: 'claude 명령을 찾을 수 없습니다.', checkedAt };
    }
    return {
      status: 'error',
      error: `claude --version 실패: ${(err as Error).message}`,
      checkedAt
    };
  }

  if (!version) {
    return { status: 'error', error: 'CLI 버전을 파싱할 수 없습니다.', checkedAt };
  }

  // 2) 최소 버전 비교 (현재 비활성화)
  if (MIN_VERSION && compareVersion(version, MIN_VERSION) < 0) {
    return { status: 'version_too_low', version, checkedAt };
  }

  // 3) CLI 경로 (best-effort, 실패해도 무시)
  const cliPath = await findClaudePath().catch(() => undefined);

  // 4) 인증 확인 (옵션)
  if (!options.verifyAuth) {
    return { status: 'installed', version, cliPath, checkedAt };
  }

  const authResult = await verifyAuth(options.env);
  return {
    status: authResult.status,
    version,
    cliPath,
    authMode: authResult.mode,
    error: authResult.error,
    checkedAt
  };
}

/**
 * 인증 ping. 비인터랙티브 호출 1회 시도하여 응답/오류 패턴으로 인증 여부 판단.
 * 비용 발생 가능 (실제 모델 호출이 일어날 수 있음). 사용자 액션 시에만 호출 권장.
 */
export async function verifyAuth(
  env?: Record<string, string>
): Promise<ClaudeVerifyAuthResult> {
  try {
    // 짧은 ping. 응답이 빠르도록 시스템 프롬프트는 단순.
    const { stdout, stderr } = await execFileAsync(
      'claude',
      ['-p', 'reply with the single word: pong'],
      {
        env: { ...process.env, ...(env ?? {}) },
        timeout: 30000,
        windowsHide: true,
        shell: true,
        maxBuffer: 1 * 1024 * 1024
      }
    );
    const out = (stdout + stderr).toLowerCase();
    if (matchesAuthError(out)) {
      return { status: 'not_authenticated', error: extractFirstLine(stderr || stdout) };
    }
    // ANTHROPIC_API_KEY가 env에 주입됐다면 api-key 모드, 아니면 추정 oauth
    const mode: 'api-key' | 'oauth' =
      env && env['ANTHROPIC_API_KEY'] ? 'api-key' : 'oauth';
    return { status: 'authenticated', mode };
  } catch (err) {
    const message = (err as Error).message;
    if (matchesAuthError(message)) {
      return { status: 'not_authenticated', error: extractFirstLine(message) };
    }
    return { status: 'error', error: `인증 확인 실패: ${message}` };
  }
}

function matchesAuthError(text: string): boolean {
  return /(unauthorized|401|please log\s*in|api key|invalid token|forbidden|403)/i.test(text);
}

function extractFirstLine(text: string): string {
  return (text.split('\n').find((l) => l.trim()) ?? '').trim();
}

/** `claude --version` 출력에서 시맨틱 버전 추출. 예: "claude 1.2.3" → "1.2.3" */
function parseVersion(stdout: string): string | undefined {
  const m = stdout.match(/(\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?)/);
  return m ? m[1] : undefined;
}

/** 1: a > b, 0: equal, -1: a < b */
function compareVersion(a: string, b: string): number {
  const norm = (v: string): number[] =>
    v.replace(/[-+].*/, '').split('.').map((s) => Number(s) || 0);
  const x = norm(a);
  const y = norm(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const xi = x[i] ?? 0;
    const yi = y[i] ?? 0;
    if (xi > yi) return 1;
    if (xi < yi) return -1;
  }
  return 0;
}

/** Windows: `where claude` / Unix: `which claude`로 실행 경로 찾기 */
async function findClaudePath(): Promise<string | undefined> {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'where' : 'which';
  try {
    const { stdout } = await execFileAsync(cmd, ['claude'], {
      timeout: 3000,
      windowsHide: true,
      shell: true
    });
    return stdout.split('\n')[0]?.trim() || undefined;
  } catch {
    return undefined;
  }
}
