import { useEffect, useRef, useState, useCallback } from 'react';
import { Send, Bot, User, Loader2, X as CloseIcon } from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import {
  useChatSessionStore,
  selectChatSessions,
  selectActiveSessionId
} from '@renderer/stores/chatSessionStore';
import SessionSwitcher from './SessionSwitcher';
import SessionHistoryDrawer from './SessionHistoryDrawer';

/**
 * 오른쪽 Claude 채팅 패널 (03-UI_설계.md §5)
 * Phase 26: 다중 세션 지원 — 활성 sessionId가 chatSessionStore에서 옴.
 */

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
}

let _seq = 0;
function uniqueId(): string {
  _seq = (_seq + 1) % 1_000_000;
  return `${Date.now()}-${_seq}`;
}

function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) {
    const k = n / 1000;
    return k < 10 ? `${k.toFixed(2)}K` : k < 100 ? `${k.toFixed(1)}K` : `${Math.round(k)}K`;
  }
  const m = n / 1_000_000;
  return m < 10 ? `${m.toFixed(2)}M` : `${m.toFixed(1)}M`;
}

export default function ChatPanel(): JSX.Element {
  const active = useProjectStore(selectActiveProject);
  const sessions = useChatSessionStore(selectChatSessions(active?.id ?? null));
  const activeSessionId = useChatSessionStore(selectActiveSessionId(active?.id ?? null));
  const loadSessions = useChatSessionStore((s) => s.load);
  const setActiveSession = useChatSessionStore((s) => s.setActive);
  const createSession = useChatSessionStore((s) => s.create);
  const renameSession = useChatSessionStore((s) => s.rename);
  const endSession = useChatSessionStore((s) => s.end);
  const markEnded = useChatSessionStore((s) => s.markEnded);
  const markAlive = useChatSessionStore((s) => s.markAlive);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [alive, setAlive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [usage, setUsage] = useState<{
    totalInput: number;
    totalOutput: number;
    lastInput: number;
    lastOutput: number;
  } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const bufferRef = useRef('');
  const sessionIdRef = useRef<string | null>(null);
  const streamingIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const respondingRef = useRef(false);
  const [responding, setResponding] = useState(false);
  const lastChunkAtRef = useRef<number>(0);
  const [lastChunkAt, setLastChunkAt] = useState<number>(0);
  const [, forceTick] = useState(0);
  const activeProjectIdRef = useRef<string | null>(null);

  const cwd = active?.codePathBackend ?? active?.codePathFrontend ?? null;

  useEffect(() => {
    activeProjectIdRef.current = active?.id ?? null;
  }, [active?.id]);

  // 프로젝트 활성화 시 세션 목록 로드
  useEffect(() => {
    if (!active) return;
    void loadSessions(active.id);
  }, [active?.id, loadSessions]);

  // 스트림 이벤트 바인딩 (한 번만)
  useEffect(() => {
    window.api.claude.onStream((sid, text) => {
      if (sid !== sessionIdRef.current) return;
      lastChunkAtRef.current = Date.now();
      setLastChunkAt(lastChunkAtRef.current);
      bufferRef.current += text;
      const streamId = streamingIdRef.current ?? `streaming-${uniqueId()}`;
      streamingIdRef.current = streamId;
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last?.role === 'assistant' && last.id === streamId) {
          return [...prev.slice(0, -1), { ...last, content: bufferRef.current }];
        }
        return [
          ...prev,
          { id: streamId, role: 'assistant', content: bufferRef.current, timestamp: Date.now() }
        ];
      });
    });

    window.api.claude.onExit((sid) => {
      const projectId = activeProjectIdRef.current;
      if (projectId) markEnded(projectId, sid);
      if (sid !== sessionIdRef.current) return;
      setAlive(false);
      setWaiting(false);
      respondingRef.current = false;
      setResponding(false);
    });

    window.api.claude.onUsage((sid, u) => {
      if (sid !== sessionIdRef.current) return;
      setUsage({
        totalInput: u.totalInput,
        totalOutput: u.totalOutput,
        lastInput: u.input,
        lastOutput: u.output
      });
      setWaiting(false);
      respondingRef.current = false;
      setResponding(false);
      const projectId = activeProjectIdRef.current;
      const finalContent = bufferRef.current;
      if (projectId && finalContent) {
        void window.api.messages.append(sid, projectId, 'assistant', finalContent);
      }
      bufferRef.current = '';
      streamingIdRef.current = null;
    });

    window.api.claude.onError((sid, error) => {
      if (sid !== sessionIdRef.current) return;
      setWaiting(false);
      respondingRef.current = false;
      setResponding(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${uniqueId()}`,
          role: 'system',
          content: `오류: ${error}`,
          timestamp: Date.now()
        }
      ]);
    });
  }, [markEnded]);

  // 활성 세션 변경 시 메시지 로드 + alive 확인 + usage 초기화
  useEffect(() => {
    sessionIdRef.current = activeSessionId;
    bufferRef.current = '';
    streamingIdRef.current = null;
    setUsage(null);
    if (activeSessionId) {
      void window.api.messages.list(activeSessionId).then((dbMsgs) => {
        if (sessionIdRef.current !== activeSessionId) return;
        setMessages(
          dbMsgs.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: m.createdAt
          }))
        );
      });
      void window.api.claude.status(activeSessionId).then(({ alive: a }) => setAlive(a));
    } else {
      setMessages([]);
      setAlive(false);
    }
  }, [activeSessionId]);

  // 자동 스크롤
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  // 생각 중 indicator 갱신용 틱
  useEffect(() => {
    if (!responding) return;
    const t = setInterval(() => forceTick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, [responding]);

  const handleStart = useCallback(async (): Promise<boolean> => {
    if (!activeSessionId || !active) return false;
    if (alive) return true;
    if (starting) return false;
    setStarting(true);
    try {
      const res = await window.api.claude.start(activeSessionId, active.id);
      if (res.ok) {
        setAlive(true);
        markAlive(active.id, activeSessionId);
        return true;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${uniqueId()}`,
          role: 'system',
          content: `세션 시작 실패: ${res.error ?? '알 수 없는 오류'}`,
          timestamp: Date.now()
        }
      ]);
      return false;
    } finally {
      setStarting(false);
    }
  }, [activeSessionId, active, alive, starting, markAlive]);

  const handleFocusInput = useCallback((): void => {
    if (!alive && !starting && cwd && activeSessionId && active) {
      void handleStart();
    }
  }, [alive, starting, cwd, activeSessionId, active, handleStart]);

  const handleEndCurrent = useCallback(async (): Promise<void> => {
    if (!activeSessionId || !active) return;
    await endSession(active.id, activeSessionId);
    setAlive(false);
  }, [activeSessionId, active, endSession]);

  const handleCreate = useCallback(async (): Promise<void> => {
    if (!active) return;
    await createSession(active.id);
    // 새 세션은 store에서 자동으로 활성으로 설정됨
  }, [active, createSession]);

  const handleSend = useCallback(async (): Promise<void> => {
    if (!input.trim() || !activeSessionId || !active || waiting) return;
    if (!alive) {
      // X 종료 후 다시 send → 자동 resume (handleStart가 ok면 main 쪽 sessions Map에 등록됨)
      const started = await handleStart();
      if (!started) return;
    }
    const text = input.trim();
    setInput('');
    bufferRef.current = '';
    streamingIdRef.current = null;
    setWaiting(true);
    respondingRef.current = true;
    setResponding(true);
    lastChunkAtRef.current = Date.now();
    setLastChunkAt(lastChunkAtRef.current);

    // 첫 메시지면 세션 이름 자동 생성 (title 비어있을 때만)
    const session = sessions.find((s) => s.id === activeSessionId);
    if (session && !session.title) {
      const autoTitle = text.length > 30 ? text.slice(0, 30) + '…' : text;
      void renameSession(active.id, activeSessionId, autoTitle);
    }

    setMessages((prev) => [
      ...prev,
      { id: `user-${uniqueId()}`, role: 'user', content: text, timestamp: Date.now() }
    ]);

    void window.api.messages.append(activeSessionId, active.id, 'user', text);
    await window.api.claude.send(activeSessionId, text);
  }, [
    input,
    activeSessionId,
    active,
    alive,
    waiting,
    sessions,
    renameSession,
    handleStart
  ]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <aside className="flex h-full flex-col bg-app-bg-secondary border-l border-white/5">
      {/* 라벨 헤더 */}
      <div className="px-3 py-1.5 border-b border-white/5 flex items-center justify-between">
        <span className="text-xs font-semibold text-app-text-muted uppercase tracking-wider">
          Claude Code
        </span>
        {alive && (
          <button
            type="button"
            onClick={handleEndCurrent}
            className="p-0.5 rounded hover:bg-app-warning/15 text-app-text-muted hover:text-app-warning text-xs flex items-center gap-1"
            title="이 세션의 CLI 종료 (history 보존)"
          >
            <CloseIcon size={11} />
            세션 종료
          </button>
        )}
      </div>

      {/* 세션 스위처 */}
      {active ? (
        <SessionSwitcher
          projectId={active.id}
          activeSessionId={activeSessionId}
          onPickSession={(id) => setActiveSession(active.id, id)}
          onCreateSession={handleCreate}
          onOpenHistory={() => setHistoryOpen(true)}
        />
      ) : null}

      {/* 메시지 */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {!active && (
          <div className="text-xs text-app-text-muted text-center py-8">
            프로젝트를 선택하세요.
          </div>
        )}
        {active && sessions.length === 0 && (
          <div className="text-xs text-app-text-muted text-center py-8 space-y-3">
            <div>아직 세션이 없습니다.</div>
            <button
              type="button"
              onClick={handleCreate}
              className="btn-primary text-xs mx-auto"
            >
              + 새 세션 만들기
            </button>
          </div>
        )}
        {(() => {
          const sinceChunk = Date.now() - lastChunkAt;
          const isThinkingNow = responding && sinceChunk > 600;
          const last = messages[messages.length - 1];
          const needsPlaceholder = responding && (!last || last.role === 'user');
          return (
            <>
              {messages.map((msg, i) => {
                const isLastAssistant =
                  msg.role === 'assistant' && i === messages.length - 1;
                return (
                  <MessageBubble
                    key={msg.id}
                    role={msg.role}
                    content={msg.content}
                    thinking={isLastAssistant && isThinkingNow}
                  />
                );
              })}
              {needsPlaceholder && (
                <MessageBubble
                  key="__thinking_placeholder__"
                  role="assistant"
                  content=""
                  thinking
                />
              )}
            </>
          );
        })()}
      </div>

      {/* 입력 영역 */}
      <div className="border-t border-white/5">
        {(waiting || starting || usage) && (
          <div className="px-3 py-1.5 border-b border-white/5 text-[10px] text-app-text-muted flex items-center gap-1.5 bg-app-accent/5">
            {(waiting || starting) && (
              <Loader2 size={10} className="animate-spin text-app-accent" />
            )}
            {starting && <span>Claude 세션 시작 중...</span>}
            {waiting && !starting && <span>Claude 응답 중...</span>}
            {usage && (
              <span className="ml-auto font-mono">
                {waiting && '· '}
                마지막 in/out: {formatTokens(usage.lastInput)}/{formatTokens(usage.lastOutput)} · 누적 in/out: {formatTokens(usage.totalInput)}/{formatTokens(usage.totalOutput)}
              </span>
            )}
          </div>
        )}
        <div className="p-3">
          <div className="flex items-end gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={handleFocusInput}
              placeholder={
                !active
                  ? '프로젝트를 선택하세요'
                  : !cwd
                  ? '코드 경로를 먼저 설정하세요'
                  : !activeSessionId
                  ? '+ 버튼으로 세션을 만드세요'
                  : starting
                  ? '세션 시작 중...'
                  : waiting
                  ? '응답을 기다리는 중...'
                  : '메시지 입력... (Enter로 전송)'
              }
              rows={3}
              disabled={!cwd || !activeSessionId || waiting}
              className="input-chat"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!activeSessionId || !input.trim() || waiting || starting}
              className="p-2 bg-app-accent text-white rounded-md hover:bg-app-accent/90 disabled:opacity-60 transition-colors"
              aria-label="전송"
            >
              {waiting || starting ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Send size={16} />
              )}
            </button>
          </div>
        </div>
      </div>

      {historyOpen && active && (
        <SessionHistoryDrawer
          projectId={active.id}
          activeSessionId={activeSessionId}
          onPickSession={(id) => {
            setActiveSession(active.id, id);
            setHistoryOpen(false);
          }}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </aside>
  );
}

function MessageBubble({
  role,
  content,
  thinking = false
}: {
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinking?: boolean;
}): JSX.Element {
  if (role === 'system') {
    return (
      <div className="message-bubble-system text-center py-1">{content}</div>
    );
  }
  const isUser = role === 'user';
  return (
    <div className={cn('flex gap-2', isUser ? 'flex-row-reverse' : 'flex-row')}>
      <div
        className={cn(
          'flex-shrink-0 h-6 w-6 rounded-full flex items-center justify-center text-[11px] relative',
          isUser ? 'bg-app-accent/20 text-app-accent' : 'bg-white/5 text-app-text-primary',
          thinking && !isUser && 'animate-pulse ring-1 ring-app-accent/40'
        )}
        title={thinking ? '생각 중...' : undefined}
      >
        {isUser ? <User size={12} /> : <Bot size={12} />}
      </div>
      <div className={cn('flex-1', isUser ? 'message-bubble-user' : 'message-bubble-assistant')}>
        {content}
        {thinking && !isUser && (
          <span className="inline-flex items-center gap-0.5 ml-1 align-middle">
            <span className="thinking-dot" style={{ animationDelay: '0ms' }} />
            <span className="thinking-dot" style={{ animationDelay: '180ms' }} />
            <span className="thinking-dot" style={{ animationDelay: '360ms' }} />
          </span>
        )}
      </div>
    </div>
  );
}
