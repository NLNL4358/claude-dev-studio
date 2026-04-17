import { useState } from 'react';
import { Info, Database, Globe, Server, Plus, type LucideIcon } from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import ProjectInfoView from '@renderer/workspaces/ProjectInfoView';
import WebViewerView from '@renderer/workspaces/WebViewerView';
import DbViewerView from '@renderer/workspaces/DbViewerView';

/**
 * 중앙 작업 영역 패널 (03-UI_설계.md §3)
 * 탭 전환 구조. Phase 4는 정적 플레이스홀더만.
 * Phase 6/7/8/10에서 각 뷰 실제 구현.
 */

type TabKey = 'info' | 'db' | 'web' | 'mcp';

interface Tab {
  key: TabKey;
  label: string;
  icon: LucideIcon;
}

const tabs: Tab[] = [
  { key: 'info', label: '정보', icon: Info },
  { key: 'db', label: 'DB 뷰어', icon: Database },
  { key: 'web', label: '웹뷰어', icon: Globe },
  { key: 'mcp', label: 'MCP 대시보드', icon: Server }
];

export default function WorkspacePanel(): JSX.Element {
  const [active, setActive] = useState<TabKey>('info');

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
              onClick={() => setActive(tab.key)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-2 text-sm rounded-t-md transition-colors relative',
                isActive
                  ? 'bg-app-bg-primary text-app-text-primary'
                  : 'text-app-text-muted hover:text-app-text-primary hover:bg-white/5'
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

      {/* 탭 콘텐츠 */}
      <div className="flex-1 overflow-auto p-6">
        {active === 'info' && <ProjectInfoView />}
        {active === 'db' && <DbViewerView />}
        {active === 'web' && <WebViewerView />}
        {active === 'mcp' && <Placeholder title="MCP 대시보드" hint="Phase 7/12에서 구현됩니다." />}
      </div>
    </section>
  );
}

function Placeholder({ title, hint }: { title: string; hint: string }): JSX.Element {
  return (
    <div className="max-w-2xl">
      <h2 className="text-xl font-semibold text-app-text-primary mb-2">{title}</h2>
      <p className="text-app-text-muted text-sm">{hint}</p>
      <div className="mt-6 border border-dashed border-white/10 rounded-lg p-8 text-center text-app-text-muted text-sm">
        (이 영역은 현재 플레이스홀더입니다)
      </div>
    </div>
  );
}
