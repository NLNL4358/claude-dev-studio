import { create } from 'zustand';
import type { ClaudeStatusInfo } from '@shared/types';

/**
 * Claude CLI 상태 / 자동 설치 진행 store (FR-10).
 * - 앱 시작 시 detect 호출 → 결과 저장
 * - main의 status-changed 이벤트 구독 (재검증·설치 완료 시 자동 갱신)
 * - 설치 진행 로그 누적
 */

interface ClaudeState {
  status: ClaudeStatusInfo | null;
  /** 진행 중인 설치 로그 (최근 N줄, 메모리 보호) */
  installLog: string[];
  /** 마지막 인증 검증 결과 */
  lastVerify: { ok: boolean; message: string } | null;
  initialized: boolean;
  loading: boolean;

  init: () => Promise<void>;
  refresh: () => Promise<void>;
  install: () => Promise<void>;
  verifyAuth: () => Promise<void>;
  openLoginGuide: () => Promise<void>;
  clearInstallLog: () => void;
}

const MAX_LOG_LINES = 200;

export const useClaudeStore = create<ClaudeState>((set, get) => ({
  status: null,
  installLog: [],
  lastVerify: null,
  initialized: false,
  loading: false,

  init: async () => {
    if (get().initialized) return;
    set({ initialized: true });

    // 이벤트 구독 (한 번만)
    window.api.claude.onStatusChanged((info) => set({ status: info }));
    window.api.claude.onInstallLog((line) =>
      set((prev) => ({
        installLog: [...prev.installLog, line].slice(-MAX_LOG_LINES)
      }))
    );
    window.api.claude.onInstallDone((result) => {
      const tail = result.ok ? '✓ 설치 완료' : `✗ 설치 실패 (exit ${result.code})${result.message ? `: ${result.message}` : ''}`;
      set((prev) => ({ installLog: [...prev.installLog, tail].slice(-MAX_LOG_LINES) }));
    });
    window.api.claude.onInstallError((msg) =>
      set((prev) => ({
        installLog: [...prev.installLog, `[에러] ${msg}`].slice(-MAX_LOG_LINES)
      }))
    );

    // 캐시된 상태가 있으면 즉시 반영
    const cached = await window.api.claude.getCachedStatus();
    if (cached) set({ status: cached });

    // 백그라운드로 한 번 검증
    await get().refresh();
  },

  refresh: async () => {
    set({ loading: true });
    try {
      const info = await window.api.claude.getStatus();
      set({ status: info });
    } finally {
      set({ loading: false });
    }
  },

  install: async () => {
    set({ installLog: [] });
    await window.api.claude.install();
  },

  verifyAuth: async () => {
    set({ loading: true, lastVerify: null });
    try {
      const result = await window.api.claude.verifyAuth();
      const ok = result.status === 'authenticated';
      set({
        lastVerify: {
          ok,
          message: ok
            ? `인증됨${result.mode ? ` (${result.mode})` : ''}`
            : result.error ?? '인증되지 않음'
        }
      });
    } finally {
      set({ loading: false });
    }
  },

  openLoginGuide: async () => {
    await window.api.claude.openLoginGuide();
  },

  clearInstallLog: () => set({ installLog: [] })
}));
