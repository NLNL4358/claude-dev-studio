import { contextBridge, ipcRenderer } from 'electron';
import { electronAPI } from '@electron-toolkit/preload';
import type {
  Project, ProjectCreateInput, ProjectUpdateInput,
  DbConnection, DbConnectionCreateInput, DbConnectionUpdateInput, DbType,
  GitChangedFile, GitFileDiff, GitRepoInfo,
  ClaudeStatusInfo, ClaudeVerifyAuthResult,
  ClaudeMessage, ClaudeMessageRole, ClaudeSession,
  LogSource, LogSourceCreateInput, LogSourceUpdateInput,
  LogEntry, LogFile, LogAnalyzeResult, LogTestResult, SshAuthMethod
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
    start: (sessionId: string, projectId: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('claude:start', sessionId, projectId),
    send: (sessionId: string, text: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('claude:send', sessionId, text),
    stop: (sessionId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('claude:stop', sessionId),
    status: (sessionId: string): Promise<{ alive: boolean }> =>
      ipcRenderer.invoke('claude:status', sessionId),
    // 모든 on* 함수: 이전 listener 자동 제거 후 등록 (React StrictMode 중복 방지)
    onStream: (callback: (sessionId: string, text: string) => void): void => {
      ipcRenderer.removeAllListeners('claude:stream');
      ipcRenderer.on('claude:stream', (_e, sessionId, text) => callback(sessionId, text));
    },
    onError: (callback: (sessionId: string, error: string) => void): void => {
      ipcRenderer.removeAllListeners('claude:error');
      ipcRenderer.on('claude:error', (_e, sessionId, error) => callback(sessionId, error));
    },
    onExit: (callback: (sessionId: string, code: number | null) => void): void => {
      ipcRenderer.removeAllListeners('claude:exit');
      ipcRenderer.on('claude:exit', (_e, sessionId, code) => callback(sessionId, code));
    },
    onUsage: (
      callback: (
        sessionId: string,
        usage: { input: number; output: number; totalInput: number; totalOutput: number }
      ) => void
    ): void => {
      ipcRenderer.removeAllListeners('claude:usage');
      ipcRenderer.on('claude:usage', (_e, sessionId, usage) => callback(sessionId, usage));
    },
    // Phase 16: 진단 / 설치
    getStatus: (): Promise<ClaudeStatusInfo> => ipcRenderer.invoke('claude:getStatus'),
    getCachedStatus: (): Promise<ClaudeStatusInfo | null> =>
      ipcRenderer.invoke('claude:getCachedStatus'),
    verifyAuth: (): Promise<ClaudeVerifyAuthResult> => ipcRenderer.invoke('claude:verifyAuth'),
    install: (): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('claude:install'),
    openLoginGuide: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('claude:openLoginGuide'),
    // Phase 17: API 키 관리
    setApiKey: (apiKey: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('claude:setApiKey', apiKey),
    getApiKeyStatus: (): Promise<{ hasKey: boolean }> =>
      ipcRenderer.invoke('claude:getApiKeyStatus'),
    clearApiKey: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('claude:clearApiKey'),
    onInstallLog: (cb: (line: string) => void): void => {
      ipcRenderer.removeAllListeners('claude:install-log');
      ipcRenderer.on('claude:install-log', (_e, line) => cb(line));
    },
    onInstallDone: (cb: (result: { ok: boolean; code: number | null; message?: string }) => void): void => {
      ipcRenderer.removeAllListeners('claude:install-done');
      ipcRenderer.on('claude:install-done', (_e, result) => cb(result));
    },
    onInstallError: (cb: (msg: string) => void): void => {
      ipcRenderer.removeAllListeners('claude:install-error');
      ipcRenderer.on('claude:install-error', (_e, msg) => cb(msg));
    },
    onStatusChanged: (cb: (info: ClaudeStatusInfo) => void): void => {
      ipcRenderer.removeAllListeners('claude:status-changed');
      ipcRenderer.on('claude:status-changed', (_e, info) => cb(info));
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
    }> => ipcRenderer.invoke('safety:check-readonly', connId, sql),
    /** 위험 쿼리 확인 요청 수신 (main → renderer) */
    onConfirmRequired: (
      cb: (payload: {
        requestId: string;
        level: 'critical' | 'high' | 'medium' | 'low' | 'safe';
        reason: string;
        sql: string;
        connectionAlias: string;
        databaseName: string;
        environment: string;
        requireDbName: boolean;
        source: 'user' | 'claude';
      }) => void
    ): void => {
      ipcRenderer.removeAllListeners('safety:confirm-required');
      ipcRenderer.on('safety:confirm-required', (_e, payload) => cb(payload));
    },
    /** 사용자 응답을 main으로 회신 */
    respondConfirm: (
      requestId: string,
      approved: boolean,
      typedDbName?: string
    ): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('safety:confirm-response', { requestId, approved, typedDbName })
  },
  ui: {
    /** main에서 탭 변경 이벤트 수신 (Claude의 app.set_active_tab 호출 결과 등) */
    onTabChanged: (cb: (key: string) => void): void => {
      ipcRenderer.removeAllListeners('ui:tab-changed');
      ipcRenderer.on('ui:tab-changed', (_e, key: string) => cb(key));
    },
    /** Claude가 실행한 DB 쿼리를 DB 뷰어에 자동 반영 */
    onClaudeQuery: (
      cb: (payload: {
        connectionAlias: string;
        connectionId: string;
        sql: string;
        result: { rows: Record<string, unknown>[]; fields: string[]; executionTimeMs: number };
      }) => void
    ): void => {
      ipcRenderer.removeAllListeners('db:claude-query');
      ipcRenderer.on('db:claude-query', (_e, payload) => cb(payload));
    },
    /** Phase 23: 웹뷰어 현재 URL을 main에 알림 (Claude가 조회할 수 있도록) */
    notifyWebUrl: (url: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('ui:web-url-changed', url),
    /** Phase 23: Claude가 web.navigate 호출 시 webview를 해당 URL로 이동 */
    onWebNavigate: (cb: (url: string) => void): void => {
      ipcRenderer.removeAllListeners('ui:web-navigate');
      ipcRenderer.on('ui:web-navigate', (_e, url: string) => cb(url));
    },
    /** Phase 23: Claude가 web.set_viewport_width 호출 시 디자인 폭 변경 */
    onWebViewportChanged: (cb: (width: number) => void): void => {
      ipcRenderer.removeAllListeners('ui:web-viewport-changed');
      ipcRenderer.on('ui:web-viewport-changed', (_e, width: number) => cb(width));
    }
  },
  log: {
    list: (projectId: string): Promise<LogSource[]> =>
      ipcRenderer.invoke('log:list', projectId),
    get: (id: string): Promise<LogSource | null> =>
      ipcRenderer.invoke('log:get', id),
    create: (input: LogSourceCreateInput): Promise<LogSource> =>
      ipcRenderer.invoke('log:create', input),
    update: (id: string, patch: LogSourceUpdateInput): Promise<LogSource | null> =>
      ipcRenderer.invoke('log:update', id, patch),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('log:delete', id),
    test: (folderPath: string, filePattern: string, encoding: string): Promise<LogTestResult> =>
      ipcRenderer.invoke('log:test', folderPath, filePattern, encoding),
    testSsh: (input: {
      host: string;
      port: number;
      username: string;
      password?: string;
      privateKeyPath?: string;
      authMethod: SshAuthMethod;
      remoteFolder: string;
      filePattern: string;
      existingId?: string;
    }): Promise<LogTestResult> => ipcRenderer.invoke('log:test-ssh', input),
    listFiles: (sourceId: string): Promise<LogFile[]> =>
      ipcRenderer.invoke('log:list-files', sourceId),
    analyze: (sourceId: string, fileName: string): Promise<LogAnalyzeResult> =>
      ipcRenderer.invoke('log:analyze', sourceId, fileName),
    tail: (sourceId: string, fileName: string, lastN?: number): Promise<LogEntry[]> =>
      ipcRenderer.invoke('log:tail', sourceId, fileName, lastN),
    search: (
      sourceId: string,
      fileName: string,
      pattern: string,
      lastN?: number
    ): Promise<LogEntry[]> =>
      ipcRenderer.invoke('log:search', sourceId, fileName, pattern, lastN),
    getAround: (
      sourceId: string,
      fileName: string,
      seq: number,
      windowSize?: number
    ): Promise<LogEntry[]> =>
      ipcRenderer.invoke('log:get-around', sourceId, fileName, seq, windowSize),
    subscribe: (
      sourceId: string
    ): Promise<{ ok: true; backlog: LogFile[] } | { ok: false; error: string }> =>
      ipcRenderer.invoke('log:subscribe', sourceId),
    unsubscribe: (sourceId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('log:unsubscribe', sourceId),
    subscribeFile: (
      sourceId: string,
      fileName: string
    ): Promise<{ ok: true; backlog: LogEntry[] } | { ok: false; error: string }> =>
      ipcRenderer.invoke('log:subscribe-file', sourceId, fileName),
    unsubscribeFile: (sourceId: string, fileName: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('log:unsubscribe-file', sourceId, fileName),
    onFolderChanged: (cb: (sourceId: string, files: LogFile[]) => void): void => {
      ipcRenderer.removeAllListeners('log:folder-changed');
      ipcRenderer.on('log:folder-changed', (_e, sourceId: string, files: LogFile[]) =>
        cb(sourceId, files)
      );
    },
    onStream: (cb: (sourceId: string, fileName: string, batch: LogEntry[]) => void): void => {
      ipcRenderer.removeAllListeners('log:stream');
      ipcRenderer.on(
        'log:stream',
        (_e, sourceId: string, fileName: string, batch: LogEntry[]) =>
          cb(sourceId, fileName, batch)
      );
    },
    onError: (
      cb: (sourceId: string, fileName: string | null, message: string) => void
    ): void => {
      ipcRenderer.removeAllListeners('log:error');
      ipcRenderer.on(
        'log:error',
        (_e, sourceId: string, fileNameOrMsg: string | null, maybeMsg?: string) => {
          // 폴더 에러: (sourceId, message)  파일 에러: (sourceId, fileName, message)
          if (maybeMsg === undefined) {
            cb(sourceId, null, fileNameOrMsg ?? '');
          } else {
            cb(sourceId, fileNameOrMsg, maybeMsg);
          }
        }
      );
    }
  },
  messages: {
    list: (sessionId: string): Promise<ClaudeMessage[]> =>
      ipcRenderer.invoke('messages:list', sessionId),
    append: (
      sessionId: string,
      projectId: string,
      role: ClaudeMessageRole,
      content: string
    ): Promise<ClaudeMessage> =>
      ipcRenderer.invoke('messages:append', sessionId, projectId, role, content),
    clear: (sessionId: string): Promise<number> =>
      ipcRenderer.invoke('messages:clear', sessionId)
  },
  // Phase 26: 다중 채팅 세션
  sessions: {
    /** 프로젝트의 모든 세션 + 활성 ID 목록 */
    list: (
      projectId: string
    ): Promise<{ sessions: ClaudeSession[]; aliveIds: string[] }> =>
      ipcRenderer.invoke('sessions:list', projectId),
    /** 새 세션 row 생성 (UUID). 실제 CLI spawn은 첫 send 시점. */
    create: (projectId: string, title: string | null = null): Promise<ClaudeSession> =>
      ipcRenderer.invoke('sessions:create', projectId, title),
    rename: (sessionId: string, title: string): Promise<boolean> =>
      ipcRenderer.invoke('sessions:rename', sessionId, title),
    /** "X 버튼" — CLI 종료, DB 보존 (history에서 다시 열기 가능) */
    end: (sessionId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('sessions:end', sessionId),
    /** "완전 삭제" — CLI 종료 + DB 메시지/세션 row 삭제 */
    delete: (sessionId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('sessions:delete', sessionId)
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
