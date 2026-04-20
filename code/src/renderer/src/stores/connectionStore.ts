import { create } from 'zustand';
import type {
  DbConnection,
  DbConnectionCreateInput,
  DbConnectionUpdateInput,
  DbType
} from '@shared/types';

export interface TestConnectionInput {
  dbType: DbType;
  host: string;
  port: number;
  username: string;
  password: string;
  databaseName: string;
  /** 수정 모드에서 password가 비어있을 때 keytar에서 기존 비번을 찾기 위한 연결 ID */
  existingId?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  serverVersion?: string;
  latencyMs: number;
  error?: string;
}

interface ConnectionState {
  byProject: Record<string, DbConnection[]>;
  loading: boolean;
  error: string | null;

  load: (projectId: string) => Promise<void>;
  create: (input: DbConnectionCreateInput) => Promise<DbConnection>;
  update: (
    projectId: string,
    id: string,
    patch: DbConnectionUpdateInput
  ) => Promise<DbConnection | null>;
  test: (input: TestConnectionInput) => Promise<TestConnectionResult>;
  remove: (projectId: string, id: string) => Promise<void>;
}

export const useConnectionStore = create<ConnectionState>((set, get) => ({
  byProject: {},
  loading: false,
  error: null,

  load: async (projectId) => {
    set({ loading: true, error: null });
    try {
      const list = await window.api.connection.list(projectId);
      set((prev) => ({
        byProject: { ...prev.byProject, [projectId]: list },
        loading: false
      }));
    } catch (e) {
      set({ error: (e as Error).message, loading: false });
    }
  },

  create: async (input) => {
    const created = await window.api.connection.create(input);
    await get().load(input.projectId);
    return created;
  },

  update: async (projectId, id, patch) => {
    const updated = await window.api.connection.update(id, patch);
    await get().load(projectId);
    return updated;
  },

  test: async (input) => {
    return window.api.connection.test(input);
  },

  remove: async (projectId, id) => {
    await window.api.connection.delete(id);
    await get().load(projectId);
  }
}));

const EMPTY_CONNECTIONS: DbConnection[] = [];

export const selectConnections = (projectId: string | null) =>
  (state: ConnectionState): DbConnection[] => {
    if (!projectId) return EMPTY_CONNECTIONS;
    return state.byProject[projectId] ?? EMPTY_CONNECTIONS;
  };
