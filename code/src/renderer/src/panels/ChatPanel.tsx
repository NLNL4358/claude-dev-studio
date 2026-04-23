import { useEffect, useRef, useState, useCallback } from 'react';
import { Send, Bot, User, Play, Square, Loader2 } from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';

/**
 * 오른쪽 Claude 채팅 패널 (03-UI_설계.md §5)
 * Claude Code CLI 세션과 연동.
 */

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
}

/** ms timestamp 기반 + 랜덤 suffix로 같은 ms에서도 고유 보장 */
let _seq = 0;
function uniqueId(): string {
  _seq = (_seq + 1) % 1_000_000;
  return `${Date.now()}-${_seq}`;
}

/** 토큰 수 포맷: 1234 → 1.2K, 1234567 → 1.2M */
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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [alive, setAlive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [usage, setUsage] = useState<{ totalInput: number; totalOutput: number; lastInput: number; lastOutput: number } | null>(null);
  const bufferRef = useRef('');
  const sessionIdRef = useRef<string | null>(null);
  const streamingIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // 응답 진행 상태 — 사용자 메시지 보낸 직후 true, onUsage/onError/onExit에서 false.
  // waiting과 달리 첫 chunk가 와도 false로 떨어지지 않음 (도구 호출 사이의 침묵을 감지하기 위함).
  const respondingRef = useRef(false);
  const [responding, setResponding] = useState(false);
  // 마지막 chunk 도착 시각 — 도구 호출 사이의 침묵 구간(>800ms) 동안 "생각 중" indicator 표시
  const lastChunkAtRef = useRef<number>(0);
  const [lastChunkAt, setLastChunkAt] = useState<number>(0);
  const [, forceTick] = useState(0);
  // Phase 18: 영속화 — usage 이벤트(응답 종료 시점) 핸들러에서 active를 참조하기 위해 ref로 보관
  const activeProjectIdRef = useRef<string | null>(null);

  const sessionId = active ? `session-${active.id}` : null;
  const cwd = active?.codePathBackend ?? active?.codePathFrontend ?? null;

  useEffect(() => {
    activeProjectIdRef.current = active?.id ?? null;
  }, [active?.id]);

  // 스트림 이벤트 바인딩 (한 번만)
  useEffect(() => {
    window.api.claude.onStream((sid, text) => {
      if (sid !== sessionIdRef.current) return;
      // 마지막 chunk 시각 갱신 — UI에서 "생각 중" indicator 표시 판단용
      lastChunkAtRef.current = Date.now();
      setLastChunkAt(lastChunkAtRef.current);
      bufferRef.current += text;
      const streamId = streamingIdRef.current ?? `streaming-${uniqueId()}`;
      streamingIdRef.current = streamId;
      // 메시지 목록에서 현재 응답의 assistant 메시지 갱신 (스트리밍 청크 병합)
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

    window.api.claude.onExit((sid, code) => {
      if (sid !== sessionIdRef.current) return;
      setAlive(false);
      setWaiting(false);
      respondingRef.current = false;
      setResponding(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${uniqueId()}`,
          role: 'system',
          content: `세션 종료 (코드: ${code})`,
          timestamp: Date.now()
        }
      ]);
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
      // Phase 18: 응답 완료 시점에 누적된 assistant 메시지를 DB에 영속화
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
  }, []);

  // 프로젝트 전환 시 세션 교체 + 영속된 메시지 로드 (Phase 18)
  useEffect(() => {
    sessionIdRef.current = sessionId;
    bufferRef.current = '';
    streamingIdRef.current = null;
    if (sessionId) {
      // 영속 메시지 로드 (user/assistant만 저장됨, system 메시지는 transient)
      void window.api.messages.list(sessionId).then((dbMsgs) => {
        // race: 다른 sessionId로 이미 전환됐다면 무시
        if (sessionIdRef.current !== sessionId) return;
        setMessages(
          dbMsgs.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: m.createdAt
          }))
        );
      });
      window.api.claude.status(sessionId).then(({ alive: a }) => setAlive(a));
    } else {
      setMessages([]);
      setAlive(false);
    }
  }, [sessionId]);

  // 자동 스크롤
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  // responding 중인데 chunk가 안 오는 침묵 구간 동안 매 500ms 리렌더 (생각 중 indicator를 자연스럽게)
  useEffect(() => {
    if (!responding) return;
    const t = setInterval(() => forceTick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, [responding]);

  const handleStart = useCallback(async () => {
    if (!sessionId || !active || alive || starting) return;
    setStarting(true);
    try {
      const res = await window.api.claude.start(sessionId, active.id);
      if (res.ok) {
        setAlive(true);
        // 기존 영속 메시지는 보존하고 시스템 메시지는 append (overwrite하지 않음)
        setMessages((prev) => [
          ...prev,
          {
            id: `sys-${uniqueId()}`,
            role: 'system',
            content: `Claude 세션 시작 — 프로젝트 "${active.name}" 컨텍스트가 자동 주입됩니다.`,
            timestamp: Date.now()
          }
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${uniqueId()}`,
            role: 'system',
            content: `세션 시작 실패: ${res.error ?? '알 수 없는 오류'}`,
            timestamp: Date.now()
          }
        ]);
      }
    } finally {
      setStarting(false);
    }
  }, [sessionId, active, alive, starting]);

  // textarea 클릭/포커스 시 자동 세션 시작 (UX: 사용자가 입력하려는 의도 = 세션 필요)
  const handleFocusInput = useCallback((): void => {
    if (!alive && !starting && cwd && sessionId && active) {
      void handleStart();
    }
  }, [alive, starting, cwd, sessionId, active, handleStart]);

  const handleStop = useCallback(async () => {
    if (!sessionId) return;
    await window.api.claude.stop(sessionId);
    setAlive(false);
  }, [sessionId]);

  const handleSend = useCallback(async () => {
    if (!input.trim() || !sessionId || !alive || waiting || !active) return;
    const text = input.trim();
    setInput('');
    bufferRef.current = '';
    // 새 응답이 시작되면 새 streaming id 부여 (이전 응답의 id와 분리)
    streamingIdRef.current = null;
    setWaiting(true);
    respondingRef.current = true;
    setResponding(true);
    lastChunkAtRef.current = Date.now();
    setLastChunkAt(lastChunkAtRef.current);

    setMessages((prev) => [
      ...prev,
      { id: `user-${uniqueId()}`, role: 'user', content: text, timestamp: Date.now() }
    ]);

    // Phase 18: 사용자 메시지를 즉시 영속화 (응답 실패해도 보존)
    void window.api.messages.append(sessionId, active.id, 'user', text);

    await window.api.claude.send(sessionId, text);
  }, [input, sessionId, alive, waiting, active]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <aside className="flex h-full flex-col bg-app-bg-secondary border-l border-white/5">
      {/* 상단 */}
      <div className="p-3 border-b border-white/5 flex items-center justify-between">
        <span className="text-xs font-semibold text-app-text-muted uppercase tracking-wider">
          Claude Code
        </span>
        <div className="flex items-center gap-1">
          {alive ? (
            <button
              type="button"
              onClick={handleStop}
              className="p-1 rounded hover:bg-app-danger/20 text-app-danger text-xs"
              title="세션 중지"
            >
              <Square size={12} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStart}
              disabled={!cwd}
              className="p-1 rounded hover:bg-app-success/20 text-app-success text-xs disabled:opacity-30"
              title={cwd ? '세션 시작' : '코드 경로를 먼저 설정하세요'}
            >
              <Play size={12} />
            </button>
          )}
          <span
            className={cn(
              'h-2 w-2 rounded-full ml-1',
              alive ? 'bg-app-success' : 'bg-app-text-muted'
            )}
          />
        </div>
      </div>

      {/* 메시지 */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {!active && (
          <div className="text-xs text-app-text-muted text-center py-8">
            프로젝트를 선택하세요.
          </div>
        )}
        {active && messages.length === 0 && !alive && (
          <div className="text-xs text-app-text-muted text-center py-8">
            {cwd ? (
              <>아래 입력창을 클릭하면 Claude 세션이 자동 시작됩니다.</>
            ) : (
              <p className="text-app-warning">
                ⚠ "정보" 탭에서 코드 경로를 먼저 설정해야 합니다.
              </p>
            )}
          </div>
        )}
        {(() => {
          // responding 중에 마지막 chunk로부터 600ms 이상 침묵 = 도구 호출/사고 중 = 생각 중 표시
          const sinceChunk = Date.now() - lastChunkAt;
          const isThinkingNow = responding && sinceChunk > 600;
          // 응답 중이지만 아직 어떤 chunk도 안 왔거나, 마지막 메시지가 user면 → placeholder bubble
          const last = messages[messages.length - 1];
          const needsPlaceholder =
            responding && (!last || last.role === 'user');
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

      {/* 입력 영역 (상단 로딩 인디케이터 + 텍스트영역) */}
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
                !cwd
                  ? '코드 경로를 먼저 설정하세요'
                  : starting
                  ? '세션 시작 중...'
                  : waiting
                  ? '응답을 기다리는 중...'
                  : '메시지 입력... (Enter로 전송)'
              }
              rows={3}
              disabled={!cwd || waiting}
              className="input-chat"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!alive || !input.trim() || waiting || starting}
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
