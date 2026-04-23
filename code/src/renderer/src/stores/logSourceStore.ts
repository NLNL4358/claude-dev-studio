import { create } from 'zustand';
import type {
  LogSource,
  LogSourceCreateInput,
  LogSourceUpdateInput,
  LogTestResult,
  SshAuthMethod
} from '@shared/types';

export interface TestSshInput {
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

interface LogSourceState {
  byProject: Record<string, LogSource[]>;
  loading: boolean;
  error: string | null;

  load: (projectId: string) => Promise<void>;
  create: (input: LogSourceCreateInput) => Promise<LogSource>;
  update: (
    projectId: string,
    id: string,
    patch: LogSourceUpdateInput
  ) => Promise<LogSource | null>;
  remove: (projectId: string, id: string) => Promise<void>;
  test: (folderPath: string, filePattern: string, encoding: string) => Promise<LogTestResult>;
  testSsh: (input: TestSshInput) => Promise<LogTestResult>;
}

export const useLogSourceStore = create<LogSourceState>((set, get) => ({
  byProject: {},
  loading: false,
  error: null,

  load: async (projectId) => {
    set({ loading: true, error: null });
    try {
      const list = await window.api.log.list(projectId);
      set((prev) => ({
        byProject: { ...prev.byProject, [projectId]: list },
        loading: false
      }));
    } catch (e) {
      set({ error: (e as Error).message, loading: false });
    }
  },

  create: async (input) => {
    const created = await window.api.log.create(input);
    await get().load(input.projectId);
    return created;
  },

  update: async (projectId, id, patch) => {
    const updated = await window.api.log.update(id, patch);
    await get().load(projectId);
    return updated;
  },

  remove: async (projectId, id) => {
    await window.api.log.delete(id);
    await get().load(projectId);
  },

  test: async (folderPath, filePattern, encoding) => {
    return window.api.log.test(folderPath, filePattern, encoding);
  },

  testSsh: async (input) => {
    return window.api.log.testSsh(input);
  }
}));

// 무한 setState 루프 방지 — 매번 새 빈 배열 반환 X
const EMPTY_LOG_SOURCES: LogSource[] = [];

export const selectLogSources = (projectId: string | null) =>
  (state: LogSourceState): LogSource[] => {
    if (!projectId) return EMPTY_LOG_SOURCES;
    return state.byProject[projectId] ?? EMPTY_LOG_SOURCES;
  };
