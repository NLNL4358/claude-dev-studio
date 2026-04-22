/**
 * 로그 뷰어 IPC 핸들러 (Phase 25-A).
 *
 * 채널:
 * - log:list / log:create / log:update / log:delete  ─ CRUD
 * - log:test                                          ─ 모달 [연결 테스트]
 * - log:tail / log:search / log:get-around            ─ 단발 조회
 * - log:subscribe / log:unsubscribe                   ─ 라이브 스트림 구독
 *
 * Main → Renderer 이벤트:
 * - log:stream (sourceId, LogEntry[])  ─ batch 전달
 * - log:error  (sourceId, message)     ─ watcher 오류
 */

import { BrowserWindow, ipcMain } from 'electron';
import type { LogSourceRepo } from '@main/db/repos/logSourceRepo';
import type {
  LogSource,
  LogSourceCreateInput,
  LogSourceUpdateInput,
  LogEntry,
  LogTestResult
} from '@shared/types';
import {
  closeAllWatchers,
  dropSource,
  getAround,
  searchOnce,
  setLogSourceRepo,
  subscribe,
  tailOnce,
  testSource,
  unsubscribe
} from '@main/log/logService';

export function registerLogHandlers(repo: LogSourceRepo): void {
  setLogSourceRepo(repo);

  // ── CRUD ──
  ipcMain.handle('log:list', (_e, projectId: string): LogSource[] => {
    return repo.listByProject(projectId);
  });

  ipcMain.handle('log:get', (_e, id: string): LogSource | null => {
    return repo.findById(id);
  });

  ipcMain.handle('log:create', (_e, input: LogSourceCreateInput): LogSource => {
    if (input.sourceType !== 'local_file') {
      throw new Error('현재 버전은 로컬 파일만 지원합니다 (다른 소스 타입은 곧 지원).');
    }
    if (!input.filePath || !input.filePath.trim()) {
      throw new Error('파일 경로가 필요합니다.');
    }
    return repo.create({
      projectId: input.projectId,
      alias: input.alias.trim(),
      sourceType: input.sourceType,
      filePath: input.filePath.trim(),
      encoding: input.encoding || 'utf-8',
      description: input.description?.trim() || null
    });
  });

  ipcMain.handle(
    'log:update',
    (_e, id: string, patch: LogSourceUpdateInput): LogSource | null => {
      // 활성 watcher가 있다면 정리 (다음 구독 시 새 설정으로 재시작)
      dropSource(id);
      return repo.update(id, {
        alias: patch.alias?.trim(),
        sourceType: patch.sourceType,
        filePath: patch.filePath?.trim() ?? undefined,
        encoding: patch.encoding,
        description: patch.description?.trim() ?? undefined
      });
    }
  );

  ipcMain.handle('log:delete', (_e, id: string): boolean => {
    dropSource(id);
    return repo.delete(id);
  });

  // ── 모달 [연결 테스트] ──
  ipcMain.handle(
    'log:test',
    async (
      _e,
      filePath: string,
      encoding: string
    ): Promise<LogTestResult> => {
      return testSource(filePath, (encoding || 'utf-8') as BufferEncoding);
    }
  );

  // ── 단발 조회 ──
  ipcMain.handle(
    'log:tail',
    async (_e, sourceId: string, lastN?: number): Promise<LogEntry[]> => {
      return tailOnce(sourceId, lastN ?? 100);
    }
  );

  ipcMain.handle(
    'log:search',
    async (
      _e,
      sourceId: string,
      pattern: string,
      lastN?: number
    ): Promise<LogEntry[]> => {
      return searchOnce(sourceId, pattern, lastN ?? 1000);
    }
  );

  ipcMain.handle(
    'log:get-around',
    async (
      _e,
      sourceId: string,
      seq: number,
      windowSize?: number
    ): Promise<LogEntry[]> => {
      return getAround(sourceId, seq, windowSize ?? 5);
    }
  );

  // ── 라이브 구독 ──
  ipcMain.handle(
    'log:subscribe',
    async (
      event,
      sourceId: string
    ): Promise<{ ok: true; backlog: LogEntry[] } | { ok: false; error: string }> => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return { ok: false, error: '활성 창을 찾을 수 없습니다.' };
      try {
        const backlog = await subscribe(sourceId, win.id);
        return { ok: true, backlog };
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
      unsubscribe(sourceId, win.id);
      return { ok: true };
    }
  );
}

export { closeAllWatchers };
