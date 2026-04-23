import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, History, Check, Pencil } from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import {
  useChatSessionStore,
  selectChatSessions,
  selectAliveIds
} from '@renderer/stores/chatSessionStore';
import type { ClaudeSession } from '@shared/types';

/**
 * Phase 26 — ChatPanel 상단 세션 스위처.
 * [활성 세션 이름 ▼] [+ 새 세션] [≡ history]
 *
 * 드롭다운 클릭하면 활성 + 유휴 세션 모두 나열, 클릭으로 전환.
 * 더블클릭으로 in-place 이름 수정.
 */
interface Props {
  projectId: string;
  activeSessionId: string | null;
  onPickSession: (id: string) => void;
  onCreateSession: () => void;
  onOpenHistory: () => void;
}

export default function SessionSwitcher({
  projectId,
  activeSessionId,
  onPickSession,
  onCreateSession,
  onOpenHistory
}: Props): JSX.Element {
  const sessions = useChatSessionStore(selectChatSessions(projectId));
  const aliveIds = useChatSessionStore(selectAliveIds(projectId));
  const renameSession = useChatSessionStore((s) => s.rename);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent): void => {
      if (!dropdownRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const activeAliveSet = new Set(aliveIds);

  const startEdit = (s: ClaudeSession): void => {
    setEditingId(s.id);
    setEditValue(s.title ?? defaultTitle(s, sessions));
  };
  const commitEdit = async (): Promise<void> => {
    if (!editingId) return;
    const title = editValue.trim();
    if (title) {
      await renameSession(projectId, editingId, title);
    }
    setEditingId(null);
  };

  return (
    <div className="relative flex items-center gap-1.5 px-3 py-2 border-b border-white/5 bg-app-bg-secondary">
      {/* 드롭다운 트리거 */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex-1 min-w-0 flex items-center gap-1.5 px-2 py-1 rounded text-xs hover:bg-white/5 transition-colors"
        title="세션 전환"
      >
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full flex-shrink-0',
            activeSessionId && activeAliveSet.has(activeSessionId)
              ? 'bg-app-success'
              : 'bg-app-text-muted'
          )}
        />
        <span className="truncate text-app-text-primary font-medium">
          {activeSession
            ? activeSession.title ?? defaultTitle(activeSession, sessions)
            : sessions.length === 0
            ? '세션 없음'
            : '세션 선택'}
        </span>
        <ChevronDown size={12} className="text-app-text-muted flex-shrink-0" />
      </button>

      <button
        type="button"
        onClick={onCreateSession}
        className="p-1 rounded hover:bg-app-accent/15 text-app-accent text-xs flex items-center gap-0.5"
        title="새 세션"
      >
        <Plus size={14} />
      </button>

      <button
        type="button"
        onClick={onOpenHistory}
        className="p-1 rounded hover:bg-white/5 text-app-text-muted text-xs"
        title="세션 history (전체 목록·이름 변경·삭제)"
      >
        <History size={14} />
      </button>

      {/* 드롭다운 패널 */}
      {open && (
        <div
          ref={dropdownRef}
          className="absolute z-30 left-3 right-3 top-full mt-1 bg-app-bg-primary border border-white/10 rounded-md shadow-lg max-h-72 overflow-y-auto"
        >
          {sessions.length === 0 ? (
            <div className="px-3 py-3 text-xs text-app-text-muted text-center">
              세션이 없습니다. + 버튼으로 새 세션을 만드세요.
            </div>
          ) : (
            sessions.map((s) => {
              const isActive = s.id === activeSessionId;
              const isAlive = activeAliveSet.has(s.id);
              const isEditing = editingId === s.id;
              return (
                <div
                  key={s.id}
                  className={cn(
                    'group flex items-center gap-2 px-2.5 py-1.5 text-xs hover:bg-white/5 cursor-pointer',
                    isActive && 'bg-app-accent/10'
                  )}
                  onClick={() => {
                    if (isEditing) return;
                    onPickSession(s.id);
                    setOpen(false);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startEdit(s);
                  }}
                  title="더블클릭으로 이름 수정"
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full flex-shrink-0',
                      isAlive ? 'bg-app-success' : 'bg-app-text-muted'
                    )}
                  />
                  {isEditing ? (
                    <input
                      type="text"
                      value={editValue}
                      autoFocus
                      onChange={(e) => setEditValue(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onBlur={() => void commitEdit()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitEdit();
                        else if (e.key === 'Escape') setEditingId(null);
                      }}
                      className="flex-1 min-w-0 bg-app-bg-tertiary border border-app-accent/40 rounded px-1.5 py-0.5 text-xs focus:outline-none"
                    />
                  ) : (
                    <span className="flex-1 min-w-0 truncate text-app-text-primary">
                      {s.title ?? defaultTitle(s, sessions)}
                    </span>
                  )}
                  <span className="text-[10px] text-app-text-muted">
                    {formatRelative(s.lastActiveAt)}
                  </span>
                  {isActive && !isEditing && (
                    <Check size={11} className="text-app-accent flex-shrink-0" />
                  )}
                  {!isEditing && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startEdit(s);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-white/10 text-app-text-muted"
                      title="이름 수정"
                    >
                      <Pencil size={10} />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

/** title이 비어있을 때 기본 표시 — "새 세션 N" */
function defaultTitle(target: ClaudeSession, all: ClaudeSession[]): string {
  // 순서: createdAt 오름차순으로 N번째 (사용자가 보는 순서와 무관, 안정적)
  const sorted = [...all].sort((a, b) => a.createdAt - b.createdAt);
  const idx = sorted.findIndex((s) => s.id === target.id);
  return `새 세션 ${idx + 1}`;
}

function formatRelative(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return '방금';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}분`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}시간`;
  return `${Math.floor(diff / 86_400_000)}일`;
}
