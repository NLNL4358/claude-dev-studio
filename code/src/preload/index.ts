import { contextBridge, ipcRenderer } from 'electron';
import { electronAPI } from '@electron-toolkit/preload';
import type {
  Project, ProjectCreateInput, ProjectUpdateInput,
  DbConnection, DbConnectionCreateInput, DbConnectionUpdateInput, DbType,
  GitChangedFile, GitFileDiff, GitRepoInfo
} from '@shared/types';

/**
 * Renderer에 안전하게 노출되는 API.
 * 각 메서드는 IPC invoke 래퍼.
 */
const api = {
  getVersion: (): Promise<string> => ipcRenderer.invoke('app:get-version'),
  project: {
    list: (): Promise<Project[]> => ipcRenderer.invoke('project:list'),
    get: (id: string): Promise<Project | null> => ipcRenderer.invoke('project:get', id),
    create: (input: ProjectCreateInput): Promise<Project> =>
      ipcRenderer.invoke('project:create', input),
    update: (id: string, patch: ProjectUpdateInput): Promise<Project | null> =>
      ipcRenderer.invoke('project:update', id, patch),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('project:delete', id)
  },
  connection: {
    list: (projectId: string): Promise<DbConnection[]> =>
      ipcRenderer.invoke('connection:list', projectId),
    create: (input: DbConnectionCreateInput): Promise<DbConnection> =>
      ipcRenderer.invoke('connection:create', input),
    update: (id: string, patch: DbConnectionUpdateInput): Promise<DbConnection | null> =>
      ipcRenderer.invoke('connection:update', id, patch),
    test: (config: {
      dbType: DbType; host: string; port: number;
      username: string; password: string; databaseName: string;
      existingId?: string; // 수정 모드에서 password 비우면 keytar에서 보강
    }): Promise<{ ok: boolean; serverVersion?: string; latencyMs: number; error?: string }> =>
      ipcRenderer.invoke('connection:test', config),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('connection:delete', id)
  },
  claude: {
    start: (sessionId: string, cwd: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('claude:start', sessionId, cwd),
    send: (sessionId: string, text: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('claude:send', sessionId, text),
    stop: (sessionId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('claude:stop', sessionId),
    status: (sessionId: string): Promise<{ alive: boolean }> =>
      ipcRenderer.invoke('claude:status', sessionId),
    onStream: (callback: (sessionId: string, text: string) => void): void => {
      ipcRenderer.on('claude:stream', (_e, sessionId, text) => callback(sessionId, text));
    },
    onError: (callback: (sessionId: string, error: string) => void): void => {
      ipcRenderer.on('claude:error', (_e, sessionId, error) => callback(sessionId, error));
    },
    onExit: (callback: (sessionId: string, code: number | null) => void): void => {
      ipcRenderer.on('claude:exit', (_e, sessionId, code) => callback(sessionId, code));
    }
  },
  db: {
    tables: (connId: string): Promise<{ name: string; schema?: string }[]> =>
      ipcRenderer.invoke('db:tables', connId),
    columns: (connId: string, tableName: string): Promise<{
      name: string; type: string; nullable: boolean; defaultValue: string | null; isPrimaryKey: boolean;
    }[]> => ipcRenderer.invoke('db:columns', connId, tableName),
    query: (connId: string, sql: string, sessionId?: string): Promise<{
      ok: boolean; rows: Record<string, unknown>[]; fields: string[];
      affectedRows?: number; executionTimeMs: number; error?: string;
    }> => ipcRenderer.invoke('db:query', connId, sql, sessionId),
    history: (connId: string, limit?: number): Promise<import('@shared/types').QueryHistoryEntry[]> =>
      ipcRenderer.invoke('db:history', connId, limit),
    disconnect: (connId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('db:disconnect', connId)
  },
  safety: {
    classify: (connId: string, sql: string): Promise<{
      level: 'critical' | 'high' | 'medium' | 'low' | 'safe';
      reason: string;
      canDryRun: boolean;
      dryRunSql?: string;
    }> => ipcRenderer.invoke('safety:classify', connId, sql),
    checkReadonly: (connId: string, sql: string): Promise<{
      blocked: boolean;
      reason?: string;
    }> => ipcRenderer.invoke('safety:check-readonly', connId, sql)
  },
  git: {
    repoInfo: (projectId: string): Promise<GitRepoInfo> =>
      ipcRenderer.invoke('git:repoInfo', projectId),
    diffStatus: (projectId: string, ref?: string): Promise<GitChangedFile[]> =>
      ipcRenderer.invoke('git:diffStatus', projectId, ref),
    diffFile: (projectId: string, filePath: string, ref?: string): Promise<GitFileDiff> =>
      ipcRenderer.invoke('git:diffFile', projectId, filePath, ref),
    diffSummary: (
      projectId: string,
      ref?: string
    ): Promise<{ filesChanged: number; insertions: number; deletions: number }> =>
      ipcRenderer.invoke('git:diffSummary', projectId, ref),
    listAllFiles: (projectId: string): Promise<string[]> =>
      ipcRenderer.invoke('git:listAllFiles', projectId),
    readFile: (
      projectId: string,
      filePath: string
    ): Promise<{ content: string; binary: boolean }> =>
      ipcRenderer.invoke('git:readFile', projectId, filePath),
    checkoutFile: (
      projectId: string,
      filePath: string,
      isUntracked: boolean
    ): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('git:checkoutFile', projectId, filePath, isUntracked),
    checkoutAll: (
      projectId: string,
      includeUntracked: boolean
    ): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('git:checkoutAll', projectId, includeUntracked),
    openInEditor: (
      projectId: string,
      filePath: string,
      editorCmd: string
    ): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('git:openInEditor', projectId, filePath, editorCmd)
  }
};

export type AppApi = typeof api;

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI);
    contextBridge.exposeInMainWorld('api', api);
  } catch (error) {
    console.error(error);
  }
} else {
  // @ts-ignore (context isolation disabled fallback)
  window.electron = electronAPI;
  // @ts-ignore
  window.api = api;
}
