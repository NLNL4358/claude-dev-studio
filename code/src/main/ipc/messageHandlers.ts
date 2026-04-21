/**
 * Claude 메시지 영속화 IPC (Phase 18, FR-10.9).
 * - messages:list — 프로젝트의 기존 대화 로드 (앱 재시작 후 복원)
 * - messages:append — 사용자/어시스턴트 메시지 한 건 저장
 * - messages:clear — 대화 전체 삭제
 *
 * sessionId는 ChatPanel에서 `session-${projectId}` 형식으로 생성. 첫 저장 시
 * SessionRepo.ensureSession이 INSERT OR IGNORE로 claude_sessions row 보장.
 */

import { ipcMain } from 'electron';
import type { SessionRepo } from '@main/db/repos/sessionRepo';
import type { ClaudeMessageRole } from '@shared/types';

export function registerMessageHandlers(sessionRepo: SessionRepo): void {
  ipcMain.handle('messages:list', (_e, sessionId: string) => {
    return sessionRepo.listMessages(sessionId);
  });

  ipcMain.handle(
    'messages:append',
    (
      _e,
      sessionId: string,
      projectId: string,
      role: ClaudeMessageRole,
      content: string
    ) => {
      sessionRepo.ensureSession(sessionId, projectId);
      return sessionRepo.appendMessage(sessionId, role, content);
    }
  );

  ipcMain.handle('messages:clear', (_e, sessionId: string) => {
    return sessionRepo.clearMessages(sessionId);
  });
}
