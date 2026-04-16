import { Plus, Settings, FileText } from 'lucide-react';
import { cn } from '@renderer/lib/utils';

/**
 * 왼쪽 프로젝트 목록 패널 (03-UI_설계.md §2)
 * Phase 4는 정적 목업. Phase 6에서 Zustand 연동 후 실제 데이터로 교체.
 */

const mockProjects = [
  { id: '1', name: '웹쇼핑몰', status: 'green' as const, active: true },
  { id: '2', name: '관리자페이지', status: 'yellow' as const, active: false },
  { id: '3', name: '블로그 v2', status: 'red' as const, active: false }
];

const statusColor: Record<'green' | 'yellow' | 'red' | 'gray', string> = {
  green: 'bg-app-success',
  yellow: 'bg-app-warning',
  red: 'bg-app-danger',
  gray: 'bg-app-text-muted'
};

export default function ProjectListPanel(): JSX.Element {
  return (
    <aside className="flex h-full flex-col bg-app-bg-secondary border-r border-white/5">
      {/* 상단: 새 프로젝트 버튼 */}
      <div className="p-3 border-b border-white/5">
        <button
          className="flex items-center justify-center gap-2 w-full rounded-md bg-app-accent/10 hover:bg-app-accent/20 text-app-accent py-2 text-sm font-medium transition-colors"
          type="button"
        >
          <Plus size={16} />
          새 프로젝트
        </button>
      </div>

      {/* 프로젝트 목록 */}
      <nav className="flex-1 overflow-y-auto p-2 space-y-1">
        {mockProjects.map((p) => (
          <button
            key={p.id}
            type="button"
            className={cn(
              'flex items-center gap-2 w-full px-2 py-2 rounded-md text-sm text-left transition-colors',
              p.active
                ? 'bg-app-accent/15 text-app-text-primary'
                : 'hover:bg-white/5 text-app-text-primary/80'
            )}
          >
            <span
              className={cn('h-2 w-2 rounded-full flex-shrink-0', statusColor[p.status])}
              aria-hidden="true"
            />
            <span className="truncate">{p.name}</span>
          </button>
        ))}
      </nav>

      {/* 하단 고정 */}
      <div className="border-t border-white/5 p-2 space-y-1">
        <button
          type="button"
          className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-sm text-app-text-primary/70 hover:bg-white/5"
        >
          <Settings size={14} />
          전역 설정
        </button>
        <button
          type="button"
          className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-sm text-app-text-primary/70 hover:bg-white/5"
        >
          <FileText size={14} />
          로그 뷰어
        </button>
      </div>
    </aside>
  );
}
