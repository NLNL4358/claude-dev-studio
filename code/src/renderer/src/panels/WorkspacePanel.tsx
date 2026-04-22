import { useEffect } from 'react';
import { Info, Database, Globe, Server, GitCompare, Plus, FileText, type LucideIcon } from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import ProjectInfoView from '@renderer/workspaces/ProjectInfoView';
import WebViewerView from '@renderer/workspaces/WebViewerView';
import DbViewerView from '@renderer/workspaces/DbViewerView';
import McpDashboardView from '@renderer/workspaces/McpDashboardView';
import CodeChangesView from '@renderer/workspaces/CodeChangesView';
import LogViewerView from '@renderer/workspaces/LogViewerView';
import { useUiStore, type TabKey } from '@renderer/stores/uiStore';

/**
 * 중앙 작업 영역 패널 (03-UI_설계.md §3)
 *
 * Phase 22: useState → uiStore. main(또는 MCP 서버)이 IPC 'ui:tab-changed' 이벤트로
 * 외부에서 탭 전환을 트리거할 수 있다 (FR-12.2, 12.8).
 */

interface Tab {
  key: TabKey;
  label: string;
  icon: LucideIcon;
}

const tabs: Tab[] = [
  { key: 'info', label: '정보', icon: Info },
  { key: 'db', label: 'DB 뷰어', icon: Database },
  { key: 'logs', label: '로그 뷰어', icon: FileText },
  { key: 'web', label: '웹뷰어', icon: Globe },
  { key: 'mcp', label: 'MCP 대시보드', icon: Server },
  { key: 'changes', label: '변경사항', icon: GitCompare }
];

const VALID_KEYS = new Set<TabKey>(['info', 'db', 'logs', 'web', 'mcp', 'changes']);

export default function WorkspacePanel(): JSX.Element {
  const active = useUiStore((s) => s.activeTab);
  const setActive = useUiStore((s) => s.setActiveTab);

  // main → renderer 탭 전환 이벤트 구독 (한 번만)
  useEffect(() => {
    window.api.ui.onTabChanged((key: string) => {
      if (VALID_KEYS.has(key as TabKey)) {
        setActive(key as TabKey, 'external');
      }
    });
  }, [setActive]);

  return (
    <section className="flex h-full flex-col bg-app-bg-primary">
      {/* 탭 바 */}
      <div className="flex items-center gap-1 px-3 pt-2 border-b border-white/5 bg-app-bg-secondary">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = active === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActive(tab.key, 'user')}
              className={cn(
                'tab-button flex items-center gap-1.5 relative',
                isActive && 'tab-button-active'
              )}
            >
              <Icon size={14} />
              {tab.label}
              {isActive && (
                <span className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-app-accent" />
              )}
            </button>
          );
        })}
        <button
          type="button"
          className="ml-1 p-1.5 text-app-text-muted hover:text-app-text-primary rounded-md hover:bg-white/5"
          aria-label="새 탭"
        >
          <Plus size={14} />
        </button>
      </div>

      {/* 탭 콘텐츠 — 모든 탭을 항상 mount하여 React state 보존.
          비활성 탭은 display:none으로 완전 숨김 (Monaco DiffEditor의 위젯 등이
          visibility:hidden을 무시하고 보이는 문제 회피).
          웹뷰어만 visibility:hidden 사용 — webview의 browsing context를 살아있게 유지. */}
      <div className="flex-1 relative">
        <TabPanel active={active === 'info'} pad>
          <ProjectInfoView />
        </TabPanel>
        <TabPanel active={active === 'db'} pad>
          <DbViewerView />
        </TabPanel>
        <TabPanel active={active === 'logs'} pad={false}>
          <LogViewerView />
        </TabPanel>
        <TabPanel active={active === 'web'} pad keepLive>
          <WebViewerView />
        </TabPanel>
        <TabPanel active={active === 'mcp'} pad>
          <McpDashboardView />
        </TabPanel>
        <TabPanel active={active === 'changes'} pad={false}>
          <CodeChangesView />
        </TabPanel>
      </div>
    </section>
  );
}

function TabPanel({
  active,
  pad,
  keepLive = false,
  children
}: {
  active: boolean;
  pad: boolean;
  /** true면 비활성 시 visibility:hidden(렌더 유지) — webview처럼 살아있어야 하는 컴포넌트용. 기본은 display:none */
  keepLive?: boolean;
  children: React.ReactNode;
}): JSX.Element {
  const hideClass = active ? '' : keepLive ? 'invisible pointer-events-none' : 'hidden';
  return (
    <div
      className={cn(
        'absolute inset-0',
        pad ? 'overflow-auto p-6' : 'overflow-hidden',
        hideClass
      )}
      aria-hidden={!active}
    >
      {children}
    </div>
  );
}
