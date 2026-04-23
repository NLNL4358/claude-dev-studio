import { ipcMain, type BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ClaudeSession } from './session';
import { buildAddDirs, buildSystemPrompt, pickPrimaryCwd } from './contextBuilder';
import { writeTempPromptFile, cleanupTempFile } from '@main/utils/tempFile';
import { setActiveProject } from '@main/mcp-server/handlers';
import { getMcpServerEntry } from '@main/mcp-server/runner';
import { writeConfigFiles, type EnvEntry } from '@main/mcp/configWriter';
import { getPassword, getClaudeApiKey } from '@main/security/credentials';
import type { ProjectRepo } from '@main/db/repos/projectRepo';
import type { ConnectionRepo } from '@main/db/repos/connectionRepo';
import type { SessionRepo } from '@main/db/repos/sessionRepo';

/**
 * Main ↔ Renderer 간 Claude 채팅 브릿지.
 * IPC를 통해 Renderer의 채팅 UI와 CLI 세션을 연결.
 *
 * Phase 16+: claude:start가 projectId를 받아 ProjectRepo+ConnectionRepo로
 * 시스템 프롬프트와 추가 폴더 권한을 자동 구성.
 */

const sessions = new Map<string, ClaudeSession>();
const sessionPromptFiles = new Map<string, string>();

export function registerClaudeHandlers(
  mainWindow: BrowserWindow,
  projectRepo: ProjectRepo,
  connRepo: ConnectionRepo,
  sessionRepo: SessionRepo
): void {
  // 세션 시작 — projectId 기반 (async — 임시 파일 write 필요)
  ipcMain.handle(
    'claude:start',
    async (
      _e,
      sessionId: string,
      projectId: string
    ): Promise<{ ok: boolean; error?: string; message?: string }> => {
      if (sessions.has(sessionId)) {
        return { ok: true, message: 'Session already running' };
      }

      const project = projectRepo.findById(projectId);
      if (!project) {
        return { ok: false, error: '프로젝트를 찾을 수 없습니다.' };
      }

      const cwd = pickPrimaryCwd(project);
      if (!cwd) {
        return { ok: false, error: '코드 경로(프론트엔드/백엔드)를 먼저 설정하세요.' };
      }
      console.log('[claude:start] project:', project.name);
      console.log('[claude:start] codePathBackend:', project.codePathBackend);
      console.log('[claude:start] codePathFrontend:', project.codePathFrontend);
      console.log('[claude:start] resolved cwd:', cwd);

      // MCP 서버 도구 핸들러가 활성 프로젝트를 알 수 있게 설정 (Phase 21)
      setActiveProject(projectId);

      // 매 세션 시작 시 .mcp.json 재생성 (HTTP 브리지 PORT/TOKEN이 매번 다름)
      try {
        const targetDir = project.codePathBackend ?? project.codePathFrontend;
        if (targetDir) {
          const conns = connRepo.listByProject(projectId);
          const entries: EnvEntry[] = [];
          for (const c of conns) {
            const pwd = await getPassword(c.id);
            if (pwd) entries.push({ connection: c, password: pwd });
          }
          writeConfigFiles(targetDir, entries, getMcpServerEntry());
          console.log('[claude:start] .mcp.json 재생성 완료:', targetDir);
        }
      } catch (err) {
        console.error('[claude:start] .mcp.json 재생성 실패:', err);
      }

      const connections = connRepo.listByProject(projectId);
      const addDirs = buildAddDirs(project, cwd);
      const promptText = buildSystemPrompt(project, connections);
      // 시스템 프롬프트를 임시 파일에 저장하고 옵션으로 전달
      const promptFile = await writeTempPromptFile(promptText, `sys-${sessionId}`);
      sessionPromptFiles.set(sessionId, promptFile);

      // .mcp.json 경로 수집 (cwd + addDirs 각각에 있을 수 있음)
      const mcpConfigPaths: string[] = [];
      const candidateDirs = [cwd, ...addDirs];
      for (const dir of candidateDirs) {
        const p = join(dir, '.mcp.json');
        const ok = existsSync(p);
        console.log('[claude:start] mcp-config check:', p, '→', ok);
        if (ok) mcpConfigPaths.push(p);
      }
      console.log('[claude:start] addDirs:', addDirs);
      console.log('[claude:start] mcpConfigPaths final:', mcpConfigPaths);

      // Phase 17: API 키가 keytar에 저장돼 있으면 ANTHROPIC_API_KEY로 주입.
      // 없으면 OAuth(claude login) 방식으로 동작.
      const apiKey = await getClaudeApiKey();
      const env: Record<string, string> = {};
      if (apiKey) env.ANTHROPIC_API_KEY = apiKey;

      // Phase 26: 메시지가 이미 있으면 첫 send부터 --resume (앱 재시작 / X 종료 후 재개)
      const existingMessageCount = sessionRepo.listMessages(sessionId).length;

      const session = new ClaudeSession(cwd, {
        addDirs,
        appendSystemPromptFile: promptFile,
        mcpConfigPaths,
        env,
        // -p 모드는 interactive 권한 승인 못 받음 → MCP 도구를 자동 승인하도록 bypass.
        // 본 앱 자체 safety classifier가 critical/high 쿼리는 별도 차단함 (Phase 24).
        permissionMode: 'bypassPermissions',
        claudeSessionId: sessionId,
        resumeFromStart: existingMessageCount > 0
      });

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

      session.on('usage', (u) => {
        safeSend('claude:usage', sessionId, u);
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
  ipcMain.handle('claude:stop', async (_e, sessionId: string) => {
    const session = sessions.get(sessionId);
    if (session) {
      session.stop();
      sessions.delete(sessionId);
    }
    const promptFile = sessionPromptFiles.get(sessionId);
    if (promptFile) {
      await cleanupTempFile(promptFile);
      sessionPromptFiles.delete(sessionId);
    }
    return { ok: true };
  });

  // 세션 상태
  ipcMain.handle('claude:status', (_e, sessionId: string) => {
    const session = sessions.get(sessionId);
    return { alive: session?.alive ?? false };
  });

  // ── Phase 26: 다중 세션 CRUD ──

  /** 프로젝트의 모든 세션 (DB) + 활성 세션 ID 목록 */
  ipcMain.handle('sessions:list', (_e, projectId: string) => {
    const list = sessionRepo.listSessions(projectId);
    const aliveIds = list
      .filter((s) => sessions.get(s.id)?.alive)
      .map((s) => s.id);
    return { sessions: list, aliveIds };
  });

  /** 새 세션 row 생성 (UUID). 실제 CLI spawn은 첫 send 시점. */
  ipcMain.handle(
    'sessions:create',
    (_e, projectId: string, title: string | null = null) => {
      return sessionRepo.createSession(projectId, title);
    }
  );

  /** 세션 이름 수정 */
  ipcMain.handle('sessions:rename', (_e, sessionId: string, title: string) => {
    return sessionRepo.updateSessionTitle(sessionId, title);
  });

  /**
   * "X 버튼" — CLI 프로세스만 종료, DB row + 메시지는 보존.
   * 사용자는 history에서 다시 열 수 있음 (다음 send 시 --resume).
   */
  ipcMain.handle('sessions:end', async (_e, sessionId: string) => {
    const session = sessions.get(sessionId);
    if (session) {
      session.stop();
      sessions.delete(sessionId);
    }
    const promptFile = sessionPromptFiles.get(sessionId);
    if (promptFile) {
      await cleanupTempFile(promptFile);
      sessionPromptFiles.delete(sessionId);
    }
    return { ok: true };
  });

  /**
   * "완전 삭제" — CLI 종료 + DB row + 메시지 모두 삭제 (CASCADE).
   */
  ipcMain.handle('sessions:delete', async (_e, sessionId: string) => {
    const session = sessions.get(sessionId);
    if (session) {
      session.stop();
      sessions.delete(sessionId);
    }
    const promptFile = sessionPromptFiles.get(sessionId);
    if (promptFile) {
      await cleanupTempFile(promptFile);
      sessionPromptFiles.delete(sessionId);
    }
    sessionRepo.deleteSession(sessionId);
    return { ok: true };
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
  for (const [, p] of sessionPromptFiles) {
    void cleanupTempFile(p);
  }
  sessionPromptFiles.clear();
}
