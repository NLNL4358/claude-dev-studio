import { create } from 'zustand';

/**
 * GUI 상태 store (FR-12.8).
 *
 * - WorkspacePanel의 active tab을 외부(main, MCP 서버)에서 제어할 수 있게 한다.
 * - main이 ui:tab-changed 이벤트를 보내면 useUiStore.setState로 전환 → WorkspacePanel 자동 리렌더.
 *
 * 향후 확장: selectedFile (변경사항 탭), selectedConnection (DB 뷰어) 등.
 */

export type TabKey = 'info' | 'db' | 'logs' | 'web' | 'mcp' | 'changes';

interface UiState {
  activeTab: TabKey;
  setActiveTab: (key: TabKey, source?: 'user' | 'external') => void;
  /** 마지막 탭 변경이 외부(Claude)였는지 사용자였는지 — UI 토스트 등에 활용 */
  lastChangeSource: 'user' | 'external';
}

export const useUiStore = create<UiState>((set) => ({
  activeTab: 'info',
  lastChangeSource: 'user',
  setActiveTab: (key, source = 'user') => set({ activeTab: key, lastChangeSource: source })
}));
