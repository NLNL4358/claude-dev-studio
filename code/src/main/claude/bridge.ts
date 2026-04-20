import { ipcMain, type BrowserWindow } from 'electron';
import { ClaudeSession } from './session';

/**
 * Main ↔ Renderer 간 Claude 채팅 브릿지.
 * IPC를 통해 Renderer의 채팅 UI와 CLI 세션을 연결.
 */

const sessions = new Map<string, ClaudeSession>();

export function registerClaudeHandlers(mainWindow: BrowserWindow): void {
  // 세션 시작
  ipcMain.handle(
    'claude:start',
    (_e, sessionId: string, cwd: string) => {
      if (sessions.has(sessionId)) {
        return { ok: true, message: 'Session already running' };
      }

      const session = new ClaudeSession(cwd);

      // 모든 send 전에 webContents 살아있는지 가드 (앱 종료 시 emit 발생 케이스)
      const safeSend = (channel: string, ...args: unknown[]): void => {
        if (mainWindow.isDestroyed()) return;
        const wc = mainWindow.webContents;
        if (wc.isDestroyed()) return;
        wc.send(channel, ...args);
      };

      session.on('data', (text: string) => {
        safeSend('claude:stream', sessionId, text);
      });

      session.on('error', (err: Error) => {
        safeSend('claude:error', sessionId, err.message);
      });

      session.on('exit', (code: number | null) => {
        sessions.delete(sessionId);
        safeSend('claude:exit', sessionId, code);
      });

      session.start();
      sessions.set(sessionId, session);
      return { ok: true };
    }
  );

  // 메시지 전송
  ipcMain.handle('claude:send', (_e, sessionId: string, text: string) => {
    const session = sessions.get(sessionId);
    if (!session?.alive) {
      return { ok: false, error: 'Session not running' };
    }
    session.send(text);
    return { ok: true };
  });

  // 세션 종료
  ipcMain.handle('claude:stop', (_e, sessionId: string) => {
    const session = sessions.get(sessionId);
    if (session) {
      session.stop();
      sessions.delete(sessionId);
    }
    return { ok: true };
  });

  // 세션 상태
  ipcMain.handle('claude:status', (_e, sessionId: string) => {
    const session = sessions.get(sessionId);
    return { alive: session?.alive ?? false };
  });
}

/**
 * 모든 세션 정리 (앱 종료 시).
 */
export function closeAllSessions(): void {
  for (const [, session] of sessions) {
    session.stop();
  }
  sessions.clear();
}
