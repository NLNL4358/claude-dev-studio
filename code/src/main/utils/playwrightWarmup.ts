/**
 * Playwright MCP 패키지를 npx 캐시에 사전 다운로드.
 * 첫 채팅에서 Claude가 Playwright 도구를 호출할 때의 30~60초 패키지 다운로드 지연을 제거.
 *
 * 동작:
 * - 앱 시작 시 백그라운드로 `npx -y @playwright/mcp@VERSION` 한 번 spawn
 * - stdin을 즉시 close하여 MCP 서버가 EOF로 자연스럽게 종료
 * - 캐시는 OS 사용자 npm-cache 폴더에 저장 (다음부터 즉시 사용 가능)
 * - Chromium 바이너리는 Playwright 첫 navigate 시 다운로드 (여기서는 캐시 안 함)
 */

import { spawn } from 'node:child_process';

/** 본 앱이 사용하는 Playwright MCP 고정 버전 */
export const PLAYWRIGHT_MCP_VERSION = '0.0.70';

let warmedUp = false;

export function warmupPlaywrightMcp(): void {
  if (warmedUp) return;
  warmedUp = true;

  try {
    const child = spawn('npx', ['-y', `@playwright/mcp@${PLAYWRIGHT_MCP_VERSION}`], {
      stdio: ['pipe', 'ignore', 'ignore'],
      shell: true,
      windowsHide: true
    });
    child.stdin?.end(); // EOF → MCP 서버 종료
    child.on('error', (err) => {
      console.warn('[playwright-warmup] spawn failed:', err.message);
    });
    child.on('exit', (code) => {
      console.log(`[playwright-warmup] @playwright/mcp@${PLAYWRIGHT_MCP_VERSION} cached (exit ${code})`);
    });
  } catch (err) {
    console.warn('[playwright-warmup] error:', (err as Error).message);
  }
}
