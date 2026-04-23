import { useEffect, useMemo, useState } from 'react';
import { X, Pencil, Square, Trash2, MessageCircle, Search, Check } from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import {
  useChatSessionStore,
  selectChatSessions,
  selectAliveIds
} from '@renderer/stores/chatSessionStore';
import type { ClaudeSession } from '@shared/types';

/**
 * Phase 26 — 세션 history 드로어 (오른쪽에서 슬라이드 인).
 * 모든 세션 카드: 이름, 마지막 활성, 메시지 N개, [열기]/[종료(CLI kill)]/[완전 삭제]
 */

interface Props {
  projectId: string;
  activeSessionId: string | null;
  onPickSession: (id: string) => void;
  onClose: () => void;
}

export default function SessionHistoryDrawer({
  projectId,
  activeSessionId,
  onPickSession,
  onClose
}: Props): JSX.Element {
  const sessions = useChatSessionStore(selectChatSessions(projectId));
  const aliveIds = useChatSessionStore(selectAliveIds(projectId));
  const renameSession = useChatSessionStore((s) => s.rename);
  const endSession = useChatSessionStore((s) => s.end);
  const removeSession = useChatSessionStore((s) => s.remove);

  const aliveSet = new Set(aliveIds);

  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [messageCounts, setMessageCounts] = useState<Record<string, number>>({});

  // 세션별 메시지 N개 미리 한 번씩 조회 (간단 — list/length만)
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      sessions.map(async (s) => {
        const msgs = await window.api.messages.list(s.id);
        return { id: s.id, count: msgs.length };
      })
    ).then((arr) => {
      if (cancelled) return;
      const next: Record<string, number> = {};
      for (const { id, count } of arr) next[id] = count;
      setMessageCounts(next);
    });
    return () => {
      cancelled = true;
    };
  }, [sessions]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => (s.title ?? '').toLowerCase().includes(q));
  }, [sessions, search]);

  const startEdit = (s: ClaudeSession): void => {
    setEditingId(s.id);
    setEditValue(s.title ?? defaultTitle(s, sessions));
  };
  const commitEdit = async (): Promise<void> => {
    if (!editingId) return;
    const title = editValue.trim();
    if (title) await renameSession(projectId, editingId, title);
    setEditingId(null);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/30"
      onClick={onClose}
    >
      <aside
        className="absolute top-0 right-0 h-full w-96 bg-app-bg-secondary border-l border-white/10 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/5">
          <span className="text-sm font-semibold text-app-text-primary">세션 history</span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/5 text-app-text-muted"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-3 py-2 border-b border-white/5">
          <div className="flex items-center gap-1.5">
            <Search size={12} className="text-app-text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="이름 검색"
              className="bg-app-bg-tertiary border border-white/5 rounded px-2 py-1 text-xs flex-1 focus:outline-none focus:border-app-accent/50"
            />
          </div>
          <div className="text-[10px] text-app-text-muted mt-1">
            {visible.length} / {sessions.length} 세션 · {aliveIds.length}개 활성
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {visible.length === 0 ? (
            <div className="text-xs text-app-text-muted text-center py-8">
              {sessions.length === 0
                ? '세션이 없습니다.'
                : '검색 결과 없음'}
            </div>
          ) : (
            visible.map((s) => {
              const isActive = s.id === activeSessionId;
              const isAlive = aliveSet.has(s.id);
              const count = messageCounts[s.id] ?? 0;
              const isEditing = editingId === s.id;
              return (
                <div
                  key={s.id}
                  className={cn(
                    'rounded border p-2.5 text-xs',
                    isActive
                      ? 'bg-app-accent/10 border-app-accent/30'
                      : 'bg-app-bg-tertiary border-white/5'
                  )}
                >
                  <div className="flex items-center gap-2 mb-1.5">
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
                        onBlur={() => void commitEdit()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitEdit();
                          else if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="flex-1 min-w-0 bg-app-bg-primary border border-app-accent/40 rounded px-1.5 py-0.5 text-xs focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => onPickSession(s.id)}
                        className="flex-1 min-w-0 text-left text-app-text-primary truncate font-medium hover:underline"
                        title="이 세션으로 전환"
                      >
                        {s.title ?? defaultTitle(s, sessions)}
                      </button>
                    )}
                    {isActive && !isEditing && (
                      <Check size={11} className="text-app-accent flex-shrink-0" />
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-[10px] text-app-text-muted mb-1.5">
                    <span className="flex items-center gap-1">
                      <MessageCircle size={10} />
                      {count} 메시지
                    </span>
                    <span>{formatRelative(s.lastActiveAt)}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(s)}
                      className="p-1 rounded text-app-text-muted hover:text-app-accent hover:bg-app-accent/10"
                      title="이름 수정"
                    >
                      <Pencil size={11} />
                    </button>
                    {isAlive && (
                      <button
                        type="button"
                        onClick={() => void endSession(projectId, s.id)}
                        className="p-1 rounded text-app-text-muted hover:text-app-warning hover:bg-app-warning/10"
                        title="CLI 종료 (history 보존)"
                      >
                        <Square size={11} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          confirm(
                            `세션 "${s.title ?? defaultTitle(s, sessions)}"을(를) 완전히 삭제할까요?\n메시지 ${count}개도 함께 사라집니다.`
                          )
                        ) {
                          void removeSession(projectId, s.id);
                        }
                      }}
                      className="p-1 rounded text-app-text-muted hover:text-app-danger hover:bg-app-danger/10 ml-auto"
                      title="완전 삭제 (메시지까지)"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}

function defaultTitle(target: ClaudeSession, all: ClaudeSession[]): string {
  const sorted = [...all].sort((a, b) => a.createdAt - b.createdAt);
  const idx = sorted.findIndex((s) => s.id === target.id);
  return `새 세션 ${idx + 1}`;
}

function formatRelative(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return '방금';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}분 전`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}시간 전`;
  return `${Math.floor(diff / 86_400_000)}일 전`;
}

