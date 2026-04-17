import { create } from 'zustand';
import type { DbConnection, DbConnectionCreateInput, DbType } from '@shared/types';

export interface TestConnectionInput {
  dbType: DbType;
  host: string;
  port: number;
  username: string;
  password: string;
  databaseName: string;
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
