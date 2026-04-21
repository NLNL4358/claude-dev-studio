import { ipcMain, type BrowserWindow, shell } from 'electron';
import { detectClaudeStatus, verifyAuth } from '@main/claude/auth';
import { claudeInstaller } from '@main/installer/claudeInstaller';
import { applyAuthCache, writeAuthCache, clearAuthCache } from '@main/utils/authCache';
import {
  saveClaudeApiKey,
  getClaudeApiKey,
  deleteClaudeApiKey
} from '@main/security/credentials';
import type { ClaudeStatusInfo } from '@shared/types';

/**
 * Claude CLI 진단 / 자동 설치 IPC 핸들러 (FR-10.1, 10.2, 10.6).
 *
 * 채널:
 * - claude:getStatus       - 가벼운 상태 감지 (--version)
 * - claude:verifyAuth      - 인증 ping (느림, 사용자 명시 시)
 * - claude:install         - npm 자동 설치 시작
 * - claude:openLoginGuide  - "claude login" 안내 (외부 브라우저)
 *
 * 이벤트 (renderer로 전송):
 * - claude:install-log     - 설치 진행 로그 한 줄
 * - claude:install-done    - 설치 종료 (ok/code)
 * - claude:install-error   - spawn 자체 실패
 * - claude:status-changed  - 상태 자동 갱신 시
 */

// 마지막 알려진 상태 캐시 (renderer가 새 창 띄울 때 즉시 응답)
let lastKnown: ClaudeStatusInfo | null = null;

export function registerClaudeAuthHandlers(mainWindow: BrowserWindow): void {
  // 가벼운 상태 감지 (+ disk 캐시로 인증 결과 보강)
  ipcMain.handle('claude:getStatus', async (): Promise<ClaudeStatusInfo> => {
    const info = await detectClaudeStatus();
    const merged = await applyAuthCache(info);
    lastKnown = merged;
    return merged;
  });

  // 마지막 알려진 상태 (즉시 반환)
  ipcMain.handle('claude:getCachedStatus', (): ClaudeStatusInfo | null => lastKnown);

  // 인증 ping (느림)
  ipcMain.handle('claude:verifyAuth', async () => {
    const result = await verifyAuth();
    // 결과를 status에도 반영 + disk 캐시 갱신
    if (lastKnown) {
      lastKnown = {
        ...lastKnown,
        status: result.status === 'error' ? lastKnown.status : result.status,
        authMode: result.mode ?? lastKnown.authMode,
        checkedAt: Date.now()
      };
      mainWindow.webContents.send('claude:status-changed', lastKnown);
    }
    if (result.status === 'authenticated') {
      await writeAuthCache({
        status: 'authenticated',
        authMode: result.mode,
        cliPath: lastKnown?.cliPath,
        version: lastKnown?.version,
        verifiedAt: Date.now()
      });
    } else if (result.status === 'not_authenticated') {
      await clearAuthCache();
    }
    return result;
  });

  // 자동 설치 시작 (이벤트로 진행 로그 전송)
  ipcMain.handle('claude:install', () => {
    if (claudeInstaller.isRunning) {
      return { ok: false, error: '이미 설치가 진행 중입니다.' };
    }

    // 진행 상태도 status에 반영
    lastKnown = {
      ...(lastKnown ?? { checkedAt: Date.now() }),
      status: 'installing',
      checkedAt: Date.now()
    };
    mainWindow.webContents.send('claude:status-changed', lastKnown);

    const onLog = (line: string): void => {
      mainWindow.webContents.send('claude:install-log', line);
    };
    const onDone = async (result: { ok: boolean; code: number | null; message?: string }): Promise<void> => {
      mainWindow.webContents.send('claude:install-done', result);
      claudeInstaller.off('log', onLog);
      claudeInstaller.off('done', onDone);
      claudeInstaller.off('error', onError);
      // 설치 후 자동 재검증
      const info = await detectClaudeStatus();
      lastKnown = info;
      mainWindow.webContents.send('claude:status-changed', info);
    };
    const onError = (err: Error): void => {
      mainWindow.webContents.send('claude:install-error', err.message);
      claudeInstaller.off('log', onLog);
      claudeInstaller.off('done', onDone);
      claudeInstaller.off('error', onError);
    };

    claudeInstaller.on('log', onLog);
    claudeInstaller.on('done', onDone);
    claudeInstaller.on('error', onError);

    claudeInstaller.start();
    return { ok: true };
  });

  // "claude login" 안내 — 외부 브라우저에서 공식 가이드 페이지 열기
  ipcMain.handle('claude:openLoginGuide', async () => {
    await shell.openExternal('https://docs.anthropic.com/en/docs/claude-code/getting-started');
    return { ok: true };
  });

  // ── Phase 17: Claude API 키 관리 ──
  ipcMain.handle('claude:setApiKey', async (_e, apiKey: string) => {
    const trimmed = (apiKey ?? '').trim();
    if (!trimmed) return { ok: false, error: 'API 키가 비어 있습니다.' };
    if (!trimmed.startsWith('sk-')) {
      return { ok: false, error: 'Anthropic API 키 형식이 아닙니다 (sk-... 로 시작).' };
    }
    await saveClaudeApiKey(trimmed);
    return { ok: true };
  });

  ipcMain.handle('claude:getApiKeyStatus', async (): Promise<{ hasKey: boolean }> => {
    const key = await getClaudeApiKey();
    return { hasKey: !!key };
  });

  ipcMain.handle('claude:clearApiKey', async (): Promise<{ ok: boolean }> => {
    const ok = await deleteClaudeApiKey();
    return { ok };
  });
}
