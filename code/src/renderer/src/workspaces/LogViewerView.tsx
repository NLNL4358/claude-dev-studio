import { useEffect, useRef, useState, useCallback } from 'react';
import {
  FileText,
  Pause,
  Play,
  Search,
  ArrowDown,
  AlertCircle,
  Trash2 as Clear
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import { useLogSourceStore, selectLogSources } from '@renderer/stores/logSourceStore';
import type { LogEntry, LogLevel } from '@shared/types';

/**
 * 로그 뷰어 (Phase 25-A).
 * 좌측: 등록된 로그 소스 목록
 * 우측: 활성 소스의 라이브 스트림 + 필터/pause/autoscroll
 *
 * 라이프사이클:
 * - 활성 소스 변경 시 unsubscribe(이전) + subscribe(새 것) → backlog 즉시 표시
 * - onStream 이벤트로 batch 도착 → entries에 append (최근 5000 cap)
 * - 컴포넌트 unmount 시 unsubscribe
 */

const MAX_RENDER = 5000;

const LEVEL_CLASS: Record<LogLevel, string> = {
  TRACE: 'text-app-text-muted',
  DEBUG: 'text-app-text-muted',
  INFO: 'text-app-text-primary',
  WARN: 'text-app-warning',
  ERROR: 'text-app-danger',
  FATAL: 'text-app-danger font-semibold'
};

export default function LogViewerView(): JSX.Element {
  const active = useProjectStore(selectActiveProject);
  const sources = useLogSourceStore(selectLogSources(active?.id ?? null));
  const loadSources = useLogSourceStore((s) => s.load);

  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [paused, setPaused] = useState(false);
  const [autoscroll, setAutoscroll] = useState(true);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const activeSourceIdRef = useRef<string | null>(null);
  activeSourceIdRef.current = activeSourceId;

  // 프로젝트 활성화 시 소스 목록 로드 + 첫 소스 자동 선택
  useEffect(() => {
    if (!active) return;
    void loadSources(active.id);
  }, [active?.id, loadSources]);

  useEffect(() => {
    if (sources.length === 0) {
      if (activeSourceId !== null) setActiveSourceId(null);
      return;
    }
    if (!activeSourceId || !sources.some((s) => s.id === activeSourceId)) {
      setActiveSourceId(sources[0].id);
    }
  }, [sources, activeSourceId]);

  // 스트림 이벤트 바인딩 (한 번만 — pausedRef/activeSourceIdRef로 안에서 분기)
  useEffect(() => {
    window.api.log.onStream((sourceId, batch) => {
      if (sourceId !== activeSourceIdRef.current) return;
      if (pausedRef.current) return;
      setEntries((prev) => {
        const next = [...prev, ...batch];
        if (next.length > MAX_RENDER) next.splice(0, next.length - MAX_RENDER);
        return next;
      });
    });
    window.api.log.onError((sourceId, message) => {
      if (sourceId !== activeSourceIdRef.current) return;
      if (message === '__TRUNCATED__') {
        setEntries([]);
        setError('파일이 truncate(또는 회전)되었습니다 — 새로 시작합니다.');
        setTimeout(() => setError(null), 3000);
      } else {
        setError(message);
      }
    });
  }, []);

  // 활성 소스 변경 시 unsubscribe(이전) → subscribe(새 것)
  useEffect(() => {
    if (!activeSourceId) {
      setEntries([]);
      return;
    }
    let cancelled = false;
    setError(null);
    setEntries([]);
    void window.api.log.subscribe(activeSourceId).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setEntries(res.backlog);
      } else {
        setError(res.error);
      }
    });
    const idAtMount = activeSourceId;
    return () => {
      cancelled = true;
      void window.api.log.unsubscribe(idAtMount);
    };
  }, [activeSourceId]);

  // 자동 스크롤
  useEffect(() => {
    if (!autoscroll) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries, autoscroll]);

  const handleClear = useCallback(() => {
    setEntries([]);
  }, []);

  if (!active) {
    return <div className="panel-empty">프로젝트를 선택하세요.</div>;
  }

  // 필터 적용
  const filterRe = (() => {
    if (!filter.trim()) return null;
    try {
      return new RegExp(filter, 'i');
    } catch {
      return null;
    }
  })();
  const visible = filterRe ? entries.filter((e) => filterRe.test(e.line)) : entries;

  return (
    <div className="flex h-full">
      {/* 좌측 — 소스 목록 */}
      <aside className="w-56 border-r border-white/5 flex flex-col bg-app-bg-secondary">
        <div className="px-3 py-2 border-b border-white/5">
          <span className="text-xs font-semibold text-app-text-muted uppercase tracking-wider">
            로그 소스
          </span>
        </div>
        <nav className="flex-1 overflow-y-auto py-1">
          {sources.length === 0 ? (
            <div className="text-xs text-app-text-muted px-3 py-3">
              등록된 로그 소스가 없습니다.
              <br />"정보" 탭에서 추가하세요.
            </div>
          ) : (
            sources.map((s) => {
              const isActive = s.id === activeSourceId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSourceId(s.id)}
                  className={cn(
                    'w-full flex items-start gap-2 px-3 py-2 text-left text-xs hover:bg-white/5 transition-colors',
                    isActive && 'bg-app-accent/10 border-l-2 border-app-accent'
                  )}
                >
                  <FileText
                    size={14}
                    className={isActive ? 'text-app-accent flex-shrink-0' : 'text-app-text-muted flex-shrink-0'}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-app-text-primary truncate font-medium">{s.alias}</div>
                    <div className="text-[10px] text-app-text-muted font-mono truncate" title={s.filePath ?? ''}>
                      {s.filePath ?? s.sourceType}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </nav>
      </aside>

      {/* 우측 — 라이브 스트림 */}
      <div className="flex-1 flex flex-col">
        {/* 상단 컨트롤 */}
        <div className="flex items-center gap-2 px-3 py-2 bg-app-bg-secondary border-b border-white/5">
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <Search size={14} className="text-app-text-muted flex-shrink-0" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="필터 (정규식, 예: ERROR|WARN)"
              className="bg-app-bg-tertiary border border-white/5 rounded px-2 py-1 text-xs font-mono flex-1 min-w-0 focus:outline-none focus:border-app-accent/50"
            />
            {filter && filterRe === null && (
              <span className="text-[10px] text-app-warning">잘못된 정규식</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPaused((v) => !v)}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded text-xs',
              paused
                ? 'bg-app-warning/15 text-app-warning border border-app-warning/30'
                : 'bg-app-bg-tertiary text-app-text-muted hover:text-app-text-primary border border-white/5'
            )}
            title={paused ? '재개' : '일시정지'}
          >
            {paused ? <Play size={12} /> : <Pause size={12} />}
            {paused ? '재개' : '정지'}
          </button>
          <button
            type="button"
            onClick={() => setAutoscroll((v) => !v)}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded text-xs',
              autoscroll
                ? 'bg-app-accent/15 text-app-accent border border-app-accent/30'
                : 'bg-app-bg-tertiary text-app-text-muted hover:text-app-text-primary border border-white/5'
            )}
            title="자동 스크롤"
          >
            <ArrowDown size={12} />
            자동
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs bg-app-bg-tertiary text-app-text-muted hover:text-app-danger border border-white/5"
            title="화면 비우기"
          >
            <Clear size={12} />
          </button>
        </div>

        {/* 본문 — 라이브 라인 */}
        {!activeSourceId ? (
          <div className="flex-1 flex items-center justify-center text-sm text-app-text-muted">
            왼쪽에서 로그 소스를 선택하세요.
          </div>
        ) : (
          <>
            {error && (
              <div className="px-3 py-1.5 bg-app-danger/10 border-b border-app-danger/30 text-xs text-app-danger flex items-center gap-1.5">
                <AlertCircle size={12} />
                {error}
              </div>
            )}
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto bg-app-bg-primary font-mono text-[11.5px] leading-relaxed"
            >
              {visible.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-app-text-muted">
                  {entries.length === 0
                    ? '로그가 비어 있습니다 — 새 로그가 들어오면 여기에 표시됩니다.'
                    : '필터 조건과 일치하는 라인이 없습니다.'}
                </div>
              ) : (
                visible.map((e) => (
                  <div
                    key={e.seq}
                    className={cn(
                      'px-3 py-0.5 hover:bg-white/[0.02] whitespace-pre-wrap break-all',
                      e.level && LEVEL_CLASS[e.level]
                    )}
                  >
                    {e.line}
                  </div>
                ))
              )}
            </div>
            <div className="px-3 py-1 border-t border-white/5 bg-app-bg-secondary text-[10px] text-app-text-muted font-mono flex items-center gap-2">
              <span>{visible.length} / {entries.length} 라인</span>
              {entries.length >= MAX_RENDER && (
                <span className="text-app-warning">· 최대 {MAX_RENDER} 라인 cap</span>
              )}
              {paused && <span className="text-app-warning">· 정지됨</span>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
