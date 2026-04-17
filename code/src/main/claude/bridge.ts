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

      session.on('data', (text: string) => {
        mainWindow.webContents.send('claude:stream', sessionId, text);
      });

      session.on('error', (err: Error) => {
        mainWindow.webContents.send('claude:error', sessionId, err.message);
      });

      session.on('exit', (code: number | null) => {
        sessions.delete(sessionId);
        mainWindow.webContents.send('claude:exit', sessionId, code);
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
