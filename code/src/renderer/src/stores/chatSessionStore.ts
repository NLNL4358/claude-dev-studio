import { create } from 'zustand';
import type { ClaudeSession } from '@shared/types';

/**
 * Phase 26 — 다중 채팅 세션 스토어.
 *
 * 모델: 프로젝트당 N개 세션 (UUID로 분리). 한 번에 1개 세션만 활성 표시.
 * - sessions: DB의 모든 세션 (프로젝트별, last_active_at 내림차순)
 * - activeIdByProject: 프로젝트별 마지막으로 본 세션 ID
 * - aliveIds: main 메모리에 살아있는 세션 (CLI 프로세스 보유) — 재시작/종료 시 비워짐
 *
 * UI 조작 → store 액션 → IPC → main → DB. main에서 결과 받으면 store 갱신.
 */

interface ChatSessionState {
  byProject: Record<string, ClaudeSession[]>;
  activeIdByProject: Record<string, string | null>;
  aliveIdsByProject: Record<string, string[]>;
  loading: boolean;
  error: string | null;

  load: (projectId: string) => Promise<void>;
  setActive: (projectId: string, sessionId: string | null) => void;
  create: (projectId: string, title?: string | null) => Promise<ClaudeSession>;
  rename: (projectId: string, sessionId: string, title: string) => Promise<void>;
  /** "X 버튼" — CLI만 종료, DB 보존 */
  end: (projectId: string, sessionId: string) => Promise<void>;
  /** "완전 삭제" — CLI 종료 + DB row + 메시지 삭제 */
  remove: (projectId: string, sessionId: string) => Promise<void>;
  /** main의 onExit 이벤트로 alive 목록에서 제거 */
  markEnded: (projectId: string, sessionId: string) => void;
  /** main의 첫 send 직후 alive 목록에 추가 */
  markAlive: (projectId: string, sessionId: string) => void;
}

const EMPTY_SESSIONS: ClaudeSession[] = [];
const EMPTY_IDS: string[] = [];

export const useChatSessionStore = create<ChatSessionState>((set) => ({
  byProject: {},
  activeIdByProject: {},
  aliveIdsByProject: {},
  loading: false,
  error: null,

  load: async (projectId) => {
    set({ loading: true, error: null });
    try {
      const { sessions, aliveIds } = await window.api.sessions.list(projectId);
      set((prev) => {
        const currentActive = prev.activeIdByProject[projectId];
        const stillExists = sessions.some((s) => s.id === currentActive);
        const nextActive = stillExists
          ? currentActive
          : sessions[0]?.id ?? null;
        return {
          byProject: { ...prev.byProject, [projectId]: sessions },
          activeIdByProject: { ...prev.activeIdByProject, [projectId]: nextActive },
          aliveIdsByProject: { ...prev.aliveIdsByProject, [projectId]: aliveIds },
          loading: false
        };
      });
    } catch (e) {
      set({ error: (e as Error).message, loading: false });
    }
  },

  setActive: (projectId, sessionId) => {
    set((prev) => ({
      activeIdByProject: { ...prev.activeIdByProject, [projectId]: sessionId }
    }));
  },

  create: async (projectId, title = null) => {
    const created = await window.api.sessions.create(projectId, title);
    set((prev) => {
      const list = [created, ...(prev.byProject[projectId] ?? [])];
      return {
        byProject: { ...prev.byProject, [projectId]: list },
        activeIdByProject: { ...prev.activeIdByProject, [projectId]: created.id }
      };
    });
    return created;
  },

  rename: async (projectId, sessionId, title) => {
    await window.api.sessions.rename(sessionId, title);
    set((prev) => {
      const list = (prev.byProject[projectId] ?? []).map((s) =>
        s.id === sessionId ? { ...s, title } : s
      );
      return { byProject: { ...prev.byProject, [projectId]: list } };
    });
  },

  end: async (projectId, sessionId) => {
    await window.api.sessions.end(sessionId);
    set((prev) => ({
      aliveIdsByProject: {
        ...prev.aliveIdsByProject,
        [projectId]: (prev.aliveIdsByProject[projectId] ?? []).filter(
          (id) => id !== sessionId
        )
      }
    }));
  },

  remove: async (projectId, sessionId) => {
    await window.api.sessions.delete(sessionId);
    set((prev) => {
      const list = (prev.byProject[projectId] ?? []).filter((s) => s.id !== sessionId);
      const wasActive = prev.activeIdByProject[projectId] === sessionId;
      const nextActive = wasActive ? list[0]?.id ?? null : prev.activeIdByProject[projectId];
      return {
        byProject: { ...prev.byProject, [projectId]: list },
        activeIdByProject: { ...prev.activeIdByProject, [projectId]: nextActive },
        aliveIdsByProject: {
          ...prev.aliveIdsByProject,
          [projectId]: (prev.aliveIdsByProject[projectId] ?? []).filter(
            (id) => id !== sessionId
          )
        }
      };
    });
  },

  markEnded: (projectId, sessionId) => {
    set((prev) => ({
      aliveIdsByProject: {
        ...prev.aliveIdsByProject,
        [projectId]: (prev.aliveIdsByProject[projectId] ?? []).filter(
          (id) => id !== sessionId
        )
      }
    }));
  },

  markAlive: (projectId, sessionId) => {
    set((prev) => {
      const cur = prev.aliveIdsByProject[projectId] ?? [];
      if (cur.includes(sessionId)) return prev;
      return {
        aliveIdsByProject: {
          ...prev.aliveIdsByProject,
          [projectId]: [...cur, sessionId]
        }
      };
    });
  }
}));

// 무한 setState 루프 방지 — 매 렌더마다 새 빈 배열 X
export const selectChatSessions = (projectId: string | null) =>
  (state: ChatSessionState): ClaudeSession[] => {
    if (!projectId) return EMPTY_SESSIONS;
    return state.byProject[projectId] ?? EMPTY_SESSIONS;
  };

export const selectActiveSessionId = (projectId: string | null) =>
  (state: ChatSessionState): string | null => {
    if (!projectId) return null;
    return state.activeIdByProject[projectId] ?? null;
  };

export const selectAliveIds = (projectId: string | null) =>
  (state: ChatSessionState): string[] => {
    if (!projectId) return EMPTY_IDS;
    return state.aliveIdsByProject[projectId] ?? EMPTY_IDS;
  };
