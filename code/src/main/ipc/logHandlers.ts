/**
 * 로그 뷰어 IPC 핸들러 (Phase 25-B-folder).
 *
 * 모델: 1 연결 = 1 폴더. 안에 여러 파일.
 *
 * 채널:
 * - log:list / log:get / log:create / log:update / log:delete  ─ CRUD
 * - log:test / log:test-ssh                                     ─ 모달 [연결 테스트] (폴더)
 * - log:list-files (sourceId)                                   ─ 단발 폴더 안 파일 목록
 * - log:analyze (sourceId, fileName)                            ─ 파일 1패스 분석 (집계)
 * - log:tail (sourceId, fileName, lastN)                        ─ 단발 tail
 * - log:search (sourceId, fileName, pattern, lastN)             ─ 단발 정규식 검색
 * - log:get-around (sourceId, fileName, seq, window)            ─ 컨텍스트
 * - log:subscribe (sourceId)                                    ─ 폴더 구독 (좌측 트리)
 * - log:unsubscribe (sourceId)                                  ─ 폴더 구독 해제
 * - log:subscribe-file (sourceId, fileName)                     ─ 활성 파일 라이브 tail
 * - log:unsubscribe-file (sourceId, fileName)                   ─ 활성 파일 구독 해제
 *
 * Main → Renderer 이벤트:
 * - log:folder-changed (sourceId, LogFile[])                    ─ 폴더 변경
 * - log:stream (sourceId, fileName, LogEntry[])                 ─ 활성 파일 batch
 * - log:error  (sourceId, fileName | null, message)             ─ 오류
 */

import { BrowserWindow, ipcMain } from 'electron';
import type { LogSourceRepo } from '@main/db/repos/logSourceRepo';
import type {
  LogSource,
  LogSourceCreateInput,
  LogSourceUpdateInput,
  LogEntry,
  LogFile,
  LogAnalyzeResult,
  LogTestResult,
  SshAuthMethod
} from '@shared/types';
import {
  analyzeFile,
  closeAllWatchers,
  dropSource,
  getAroundFile,
  listFiles,
  searchFile,
  setLogSourceRepo,
  subscribeFile,
  subscribeFolder,
  tailFile,
  testFolderSource,
  testSshFolderSource,
  unsubscribeFile,
  unsubscribeFolder
} from '@main/log/logService';
import {
  saveLogSshPassword,
  getLogSshPassword,
  deleteLogSshPassword
} from '@main/security/credentials';

export function registerLogHandlers(repo: LogSourceRepo): void {
  setLogSourceRepo(repo);

  // ── CRUD ──
  ipcMain.handle('log:list', (_e, projectId: string): LogSource[] => {
    return repo.listByProject(projectId);
  });

  ipcMain.handle('log:get', (_e, id: string): LogSource | null => {
    return repo.findById(id);
  });

  ipcMain.handle('log:create', async (_e, input: LogSourceCreateInput): Promise<LogSource> => {
    if (input.sourceType === 'local_file') {
      if (!input.folderPath || !input.folderPath.trim()) {
        throw new Error('폴더 경로가 필요합니다.');
      }
    } else if (input.sourceType === 'ssh_tail') {
      if (
        !input.sshHost ||
        !input.sshUser ||
        !input.remoteFolderPath ||
        !input.sshAuthMethod
      ) {
        throw new Error('SSH 호스트/사용자/원격 폴더/인증 방식이 필요합니다.');
      }
    } else {
      throw new Error(`이 연결 타입은 아직 지원되지 않습니다: ${input.sourceType}`);
    }

    const created = repo.create({
      projectId: input.projectId,
      alias: input.alias.trim(),
      sourceType: input.sourceType,
      folderPath: input.folderPath?.trim() ?? null,
      remoteFolderPath: input.remoteFolderPath?.trim() ?? null,
      filePattern: (input.filePattern ?? '').trim(),
      filePath: null,
      encoding: input.encoding || 'utf-8',
      description: input.description?.trim() || null,
      sshHost: input.sshHost?.trim() ?? null,
      sshPort: input.sshPort ?? (input.sourceType === 'ssh_tail' ? 22 : null),
      sshUser: input.sshUser?.trim() ?? null,
      sshAuthMethod: input.sshAuthMethod ?? null,
      sshKeyPath: input.sshKeyPath?.trim() ?? null,
      remoteFilePath: null
    });

    if (input.sourceType === 'ssh_tail' && input.sshPassword) {
      await saveLogSshPassword(created.id, input.sshPassword);
    }
    return created;
  });

  ipcMain.handle(
    'log:update',
    async (_e, id: string, patch: LogSourceUpdateInput): Promise<LogSource | null> => {
      // 활성 watcher가 있다면 정리 (다음 구독 시 새 설정으로 재시작)
      dropSource(id);
      const updated = repo.update(id, {
        alias: patch.alias?.trim(),
        sourceType: patch.sourceType,
        folderPath: patch.folderPath?.trim() ?? undefined,
        remoteFolderPath: patch.remoteFolderPath?.trim() ?? undefined,
        filePattern: patch.filePattern?.trim() ?? undefined,
        encoding: patch.encoding,
        description: patch.description?.trim() ?? undefined,
        sshHost: patch.sshHost?.trim() ?? undefined,
        sshPort: patch.sshPort,
        sshUser: patch.sshUser?.trim() ?? undefined,
        sshAuthMethod: patch.sshAuthMethod,
        sshKeyPath: patch.sshKeyPath?.trim() ?? undefined
      });
      if (patch.sshPassword) {
        await saveLogSshPassword(id, patch.sshPassword);
      }
      return updated;
    }
  );

  ipcMain.handle('log:delete', async (_e, id: string): Promise<boolean> => {
    dropSource(id);
    try {
      await deleteLogSshPassword(id);
    } catch {
      /* 없을 수 있음 — 무시 */
    }
    return repo.delete(id);
  });

  // ── 모달 [연결 테스트] — 로컬 폴더 ──
  ipcMain.handle(
    'log:test',
    async (
      _e,
      folderPath: string,
      filePattern: string,
      encoding: string
    ): Promise<LogTestResult> => {
      return testFolderSource(
        folderPath,
        filePattern ?? '',
        (encoding || 'utf-8') as BufferEncoding
      );
    }
  );

  // ── 모달 [연결 테스트] — SSH 원격 폴더 ──
  ipcMain.handle(
    'log:test-ssh',
    async (
      _e,
      input: {
        host: string;
        port: number;
        username: string;
        password?: string;
        privateKeyPath?: string;
        authMethod: SshAuthMethod;
        remoteFolder: string;
        filePattern: string;
        existingId?: string;
      }
    ): Promise<LogTestResult> => {
      let pwd = input.password;
      if (!pwd && input.existingId) {
        const stored = await getLogSshPassword(input.existingId);
        if (stored) pwd = stored;
      }
      return testSshFolderSource({
        host: input.host,
        port: input.port,
        username: input.username,
        password: pwd,
        privateKeyPath: input.privateKeyPath,
        authMethod: input.authMethod,
        remoteFolder: input.remoteFolder,
        filePattern: input.filePattern ?? ''
      });
    }
  );

  // ── 폴더 단발: 파일 목록 ──
  ipcMain.handle('log:list-files', async (_e, sourceId: string): Promise<LogFile[]> => {
    return listFiles(sourceId);
  });

  // ── 통합 분석 (Phase 27) — 파일 1패스 스캔 → 집계만 반환 ──
  ipcMain.handle(
    'log:analyze',
    async (_e, sourceId: string, fileName: string): Promise<LogAnalyzeResult> => {
      return analyzeFile(sourceId, fileName);
    }
  );

  // ── 단발 조회 (활성 파일 인자) ──
  ipcMain.handle(
    'log:tail',
    async (_e, sourceId: string, fileName: string, lastN?: number): Promise<LogEntry[]> => {
      return tailFile(sourceId, fileName, lastN ?? 100);
    }
  );

  ipcMain.handle(
    'log:search',
    async (
      _e,
      sourceId: string,
      fileName: string,
      pattern: string,
      lastN?: number
    ): Promise<LogEntry[]> => {
      return searchFile(sourceId, fileName, pattern, lastN ?? 1000);
    }
  );

  ipcMain.handle(
    'log:get-around',
    async (
      _e,
      sourceId: string,
      fileName: string,
      seq: number,
      windowSize?: number
    ): Promise<LogEntry[]> => {
      return getAroundFile(sourceId, fileName, seq, windowSize ?? 5);
    }
  );

  // ── 폴더 구독 (좌측 파일 목록 라이브) ──
  ipcMain.handle(
    'log:subscribe',
    async (
      event,
      sourceId: string
    ): Promise<{ ok: true; backlog: LogFile[] } | { ok: false; error: string }> => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return { ok: false, error: '활성 창을 찾을 수 없습니다.' };
      try {
        const files = await subscribeFolder(sourceId, win.id);
        return { ok: true, backlog: files };
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    }
  );

  ipcMain.handle(
    'log:unsubscribe',
    (event, sourceId: string): { ok: boolean } => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return { ok: false };
      unsubscribeFolder(sourceId, win.id);
      return { ok: true };
    }
  );

  // ── 활성 파일 구독 (우측 라이브 tail) ──
  ipcMain.handle(
    'log:subscribe-file',
    async (
      event,
      sourceId: string,
      fileName: string
    ): Promise<{ ok: true; backlog: LogEntry[] } | { ok: false; error: string }> => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return { ok: false, error: '활성 창을 찾을 수 없습니다.' };
      try {
        const backlog = await subscribeFile(sourceId, fileName, win.id);
        return { ok: true, backlog };
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    }
  );

  ipcMain.handle(
    'log:unsubscribe-file',
    (event, sourceId: string, fileName: string): { ok: boolean } => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return { ok: false };
      unsubscribeFile(sourceId, fileName, win.id);
      return { ok: true };
    }
  );
}

export { closeAllWatchers };
