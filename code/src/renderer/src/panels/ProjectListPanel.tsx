import { useEffect } from 'react';
import { Plus, Settings, FileText, Trash2 } from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { useProjectStore } from '@renderer/stores/projectStore';

/**
 * 왼쪽 프로젝트 목록 패널 (03-UI_설계.md §2)
 */

export default function ProjectListPanel(): JSX.Element {
  const { projects, activeId, loadAll, setActive, create, remove, loading, error } =
    useProjectStore();

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleNew = async (): Promise<void> => {
    const name = window.prompt('새 프로젝트 이름을 입력하세요:');
    if (!name || !name.trim()) return;
    await create({
      name: name.trim(),
      description: null,
      codePathFrontend: null,
      codePathBackend: null,
      defaultWebUrl: null,
      metadataJson: null
    });
  };

  const handleDelete = async (id: string, name: string): Promise<void> => {
    if (!window.confirm(`프로젝트 "${name}"을(를) 삭제하시겠습니까?`)) return;
    await remove(id);
  };

  return (
    <aside className="flex h-full flex-col bg-app-bg-secondary border-r border-white/5">
      <div className="p-3 border-b border-white/5">
        <button
          type="button"
          onClick={handleNew}
          className="flex items-center justify-center gap-2 w-full rounded-md bg-app-accent/10 hover:bg-app-accent/20 text-app-accent py-2 text-sm font-medium transition-colors"
        >
          <Plus size={16} />
          새 프로젝트
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-2 space-y-1">
        {loading && projects.length === 0 && (
          <div className="text-xs text-app-text-muted px-2 py-3">로딩 중...</div>
        )}
        {error && <div className="text-xs text-app-danger px-2 py-3">오류: {error}</div>}
        {!loading && !error && projects.length === 0 && (
          <div className="text-xs text-app-text-muted px-2 py-6 text-center">
            프로젝트가 없습니다.
            <br />위의 <span className="text-app-accent">+</span> 버튼으로 추가하세요.
          </div>
        )}

        {projects.map((p) => {
          const isActive = p.id === activeId;
          return (
            <div key={p.id} className="group relative">
              <button
                type="button"
                onClick={() => setActive(p.id)}
                className={cn(
                  'flex items-center gap-2 w-full px-2 py-2 rounded-md text-sm text-left transition-colors',
                  isActive
                    ? 'bg-app-accent/15 text-app-text-primary'
                    : 'hover:bg-white/5 text-app-text-primary/80'
                )}
              >
                <span
                  className="h-2 w-2 rounded-full flex-shrink-0 bg-app-text-muted"
                  aria-hidden="true"
                />
                <span className="truncate flex-1">{p.name}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDelete(p.id, p.name);
                }}
                className="absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-app-danger/20 hover:text-app-danger transition-opacity"
                aria-label={`${p.name} 삭제`}
              >
                <Trash2 size={12} />
              </button>
            </div>
          );
        })}
      </nav>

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
