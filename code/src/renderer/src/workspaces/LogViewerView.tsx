import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  FileText,
  Folder,
  Pause,
  Play,
  Search,
  ArrowDown,
  AlertCircle,
  Trash2 as Clear,
  Clipboard,
  Check,
  X as XIcon,
  Info
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import { useLogSourceStore, selectLogSources } from '@renderer/stores/logSourceStore';
import type { LogEntry, LogFile, LogLevel, LogSource } from '@shared/types';

/**
 * 로그 뷰어 (Phase 25-B-folder).
 *
 * 모델: 1 연결 = 1 폴더. 안에 여러 파일.
 *
 * 레이아웃 (DB 뷰어 패턴):
 * - 상단: 활성 연결 셀렉트
 * - 좌측: 폴더 안 파일 목록 (mtime 내림차순, 검색)
 * - 우측: 활성 파일의 라이브 tail (필터/정지/자동/지우기)
 *
 * 라이프사이클:
 * - 활성 연결 변경 → unsubscribeFolder(이전) + subscribeFolder(새 것). backlog는 LogFile[].
 * - 좌측에서 파일 클릭 → unsubscribeFile(이전) + subscribeFile(새 것). backlog는 LogEntry[].
 * - 폴더 변경 이벤트(log:folder-changed)로 좌측 트리 라이브 갱신.
 * - 파일 변경 이벤트(log:stream)로 우측 라이브 라인 추가.
 */

const MAX_RENDER = 5000;
const NEW_FILE_BADGE_MS = 30_000;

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

  // 활성 연결 / 활성 파일
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [files, setFiles] = useState<LogFile[]>([]);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [fileSearch, setFileSearch] = useState('');
  /** 새 파일 등장 표시 — fileName → 등장 시각 */
  const [newFileMarks, setNewFileMarks] = useState<Map<string, number>>(new Map());

  // 우측 라이브 tail
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [paused, setPaused] = useState(false);
  const [autoscroll, setAutoscroll] = useState(true);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  /** "처음 200줄만 표시" 안내 박스 — sessionStorage로 닫음 상태 기억 */
  const [hintHidden, setHintHidden] = useState<boolean>(
    () => sessionStorage.getItem('logViewer.hintHidden') === '1'
  );
  /** 클립보드 복사 피드백 — 복사된 fileName (상단 안내 박스 버튼은 '__main__') */
  const [copiedFor, setCopiedFor] = useState<string | null>(null);

  const dismissHint = useCallback(() => {
    setHintHidden(true);
    sessionStorage.setItem('logViewer.hintHidden', '1');
  }, []);

  const copyLessCommand = useCallback(
    async (fileName: string, feedbackKey: string): Promise<void> => {
      const source = sources.find((s) => s.id === activeSourceId);
      if (!source) return;
      const cmd = buildLessCommand(source, fileName);
      try {
        await navigator.clipboard.writeText(cmd);
        setCopiedFor(feedbackKey);
        setTimeout(() => setCopiedFor((c) => (c === feedbackKey ? null : c)), 1500);
      } catch (err) {
        setError(`클립보드 복사 실패: ${(err as Error).message}`);
      }
    },
    [sources, activeSourceId]
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const activeSourceIdRef = useRef<string | null>(null);
  activeSourceIdRef.current = activeSourceId;
  const activeFileNameRef = useRef<string | null>(null);
  activeFileNameRef.current = activeFileName;

  // 프로젝트 활성화 시 소스 목록 로드
  useEffect(() => {
    if (!active) return;
    void loadSources(active.id);
  }, [active?.id, loadSources]);

  // 첫 연결 자동 선택
  useEffect(() => {
    if (sources.length === 0) {
      if (activeSourceId !== null) setActiveSourceId(null);
      return;
    }
    if (!activeSourceId || !sources.some((s) => s.id === activeSourceId)) {
      setActiveSourceId(sources[0].id);
    }
  }, [sources, activeSourceId]);

  // 폴더 변경/스트림/오류 이벤트 — 한 번만 바인딩, ref로 분기
  useEffect(() => {
    window.api.log.onFolderChanged((sourceId, list) => {
      if (sourceId !== activeSourceIdRef.current) return;
      setFiles((prev) => {
        // 새 파일 감지 → 30초 동안 🆕 배지
        const prevNames = new Set(prev.map((f) => f.name));
        const additions = list.filter((f) => !prevNames.has(f.name)).map((f) => f.name);
        if (additions.length > 0) {
          setNewFileMarks((m) => {
            const next = new Map(m);
            const now = Date.now();
            for (const n of additions) next.set(n, now);
            return next;
          });
        }
        return list;
      });
    });

    window.api.log.onStream((sourceId, fileName, batch) => {
      if (sourceId !== activeSourceIdRef.current) return;
      if (fileName !== activeFileNameRef.current) return;
      if (pausedRef.current) return;
      setEntries((prev) => {
        const next = [...prev, ...batch];
        if (next.length > MAX_RENDER) next.splice(0, next.length - MAX_RENDER);
        return next;
      });
    });

    window.api.log.onError((sourceId, fileName, message) => {
      if (sourceId !== activeSourceIdRef.current) return;
      // 폴더 에러는 fileName=null. 파일 에러는 활성 파일과 일치할 때만.
      if (fileName !== null && fileName !== activeFileNameRef.current) return;
      if (message === '__TRUNCATED__') {
        setEntries([]);
        setError('파일이 truncate(또는 회전)되었습니다 — 새로 시작합니다.');
        setTimeout(() => setError(null), 3000);
      } else {
        setError(message);
      }
    });
  }, []);

  // 활성 연결 변경 → 폴더 구독
  useEffect(() => {
    if (!activeSourceId) {
      setFiles([]);
      setActiveFileName(null);
      setEntries([]);
      return;
    }
    let cancelled = false;
    setError(null);
    setFiles([]);
    setActiveFileName(null);
    setEntries([]);
    void window.api.log.subscribe(activeSourceId).then((res) => {
      if (cancelled) {
        console.log('[LogViewerView] subscribe cancelled before resolve');
        return;
      }
      console.log('[LogViewerView] subscribe res', res);
      if (res.ok) {
        setFiles(res.backlog);
        // 가장 최근 mtime 파일 자동 선택
        if (res.backlog.length > 0) {
          setActiveFileName(res.backlog[0].name);
        }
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

  // 활성 파일 변경 → 파일 구독
  useEffect(() => {
    if (!activeSourceId || !activeFileName) {
      setEntries([]);
      return;
    }
    let cancelled = false;
    setError(null);
    setEntries([]);
    void window.api.log.subscribeFile(activeSourceId, activeFileName).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setEntries(res.backlog);
      } else {
        setError(res.error);
      }
    });
    const sIdAtMount = activeSourceId;
    const fNameAtMount = activeFileName;
    return () => {
      cancelled = true;
      void window.api.log.unsubscribeFile(sIdAtMount, fNameAtMount);
    };
  }, [activeSourceId, activeFileName]);

  // 자동 스크롤
  useEffect(() => {
    if (!autoscroll) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries, autoscroll]);

  // 🆕 배지 자동 만료 (60초마다 정리)
  useEffect(() => {
    const t = setInterval(() => {
      setNewFileMarks((m) => {
        const now = Date.now();
        let changed = false;
        const next = new Map(m);
        for (const [n, ts] of m) {
          if (now - ts > NEW_FILE_BADGE_MS) {
            next.delete(n);
            changed = true;
          }
        }
        return changed ? next : m;
      });
    }, 5000);
    return () => clearInterval(t);
  }, []);

  const handleClear = useCallback(() => {
    setEntries([]);
  }, []);

  // 좌측 파일 검색 (정렬은 폴더 watcher가 mtime 내림차순으로 보내므로 그대로)
  const visibleFiles = useMemo(() => {
    if (!fileSearch.trim()) return files;
    const q = fileSearch.toLowerCase();
    return files.filter((f) => f.name.toLowerCase().includes(q));
  }, [files, fileSearch]);

  // 우측 라인 필터 (정규식)
  const filterRe = (() => {
    if (!filter.trim()) return null;
    try {
      return new RegExp(filter, 'i');
    } catch {
      return null;
    }
  })();
  const visible = filterRe ? entries.filter((e) => filterRe.test(e.line)) : entries;

  if (!active) {
    return <div className="panel-empty">프로젝트를 선택하세요.</div>;
  }

  if (sources.length === 0) {
    return (
      <div className="panel-empty">
        등록된 로그 연결이 없습니다 — "정보" 탭의 로그 연결 섹션에서 폴더를 추가하세요.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* 상단 — 활성 연결 셀렉트 */}
      <div className="flex items-center gap-2 px-3 py-2 bg-app-bg-secondary border-b border-white/5">
        <Folder size={14} className="text-app-text-muted flex-shrink-0" />
        <span className="text-xs text-app-text-muted">로그 연결</span>
        <select
          value={activeSourceId ?? ''}
          onChange={(e) => setActiveSourceId(e.target.value || null)}
          className="bg-app-bg-tertiary border border-white/5 rounded px-2 py-1 text-xs flex-1 max-w-md focus:outline-none focus:border-app-accent/50"
        >
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.alias} · {s.sourceType === 'local_file' ? '📁' : '🔗'}{' '}
              {s.folderPath ?? s.remoteFolderPath ?? ''}
              {s.filePattern && ` (${s.filePattern})`}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* 좌측 — 파일 목록 */}
        <aside className="w-72 border-r border-white/5 flex flex-col bg-app-bg-secondary">
          <div className="px-2 py-1.5 border-b border-white/5">
            <div className="flex items-center gap-1.5">
              <Search size={12} className="text-app-text-muted flex-shrink-0" />
              <input
                type="text"
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                placeholder="파일 검색"
                className="bg-app-bg-tertiary border border-white/5 rounded px-2 py-0.5 text-xs flex-1 min-w-0 focus:outline-none focus:border-app-accent/50"
              />
            </div>
            <div className="text-[10px] text-app-text-muted mt-1">
              {visibleFiles.length} / {files.length} 파일
            </div>
          </div>
          <nav className="flex-1 overflow-y-auto py-1">
            {files.length === 0 ? (
              <div className="text-xs text-app-text-muted px-3 py-3">
                폴더가 비어 있거나 패턴과 일치하는 파일이 없습니다.
              </div>
            ) : visibleFiles.length === 0 ? (
              <div className="text-xs text-app-text-muted px-3 py-3">검색 결과 없음</div>
            ) : (
              visibleFiles.map((f) => {
                const isActive = f.name === activeFileName;
                const isNew = newFileMarks.has(f.name);
                const wasCopied = copiedFor === `file:${f.name}`;
                return (
                  <div
                    key={f.name}
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveFileName(f.name)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveFileName(f.name);
                      }
                    }}
                    className={cn(
                      'group w-full flex items-start gap-2 px-3 py-2 text-left text-xs hover:bg-white/5 transition-colors cursor-pointer relative',
                      isActive && 'bg-app-accent/10 border-l-2 border-app-accent'
                    )}
                  >
                    <FileText
                      size={14}
                      className={
                        isActive
                          ? 'text-app-accent flex-shrink-0 mt-0.5'
                          : 'text-app-text-muted flex-shrink-0 mt-0.5'
                      }
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-app-text-primary truncate font-mono flex items-center gap-1">
                        <span className="truncate">{f.name}</span>
                        {isNew && (
                          <span className="text-[9px] bg-app-accent/20 text-app-accent px-1 rounded flex-shrink-0">
                            🆕
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-app-text-muted flex gap-2">
                        <span>{formatRelativeTime(f.mtimeMs)}</span>
                        <span>·</span>
                        <span>{formatFileSize(f.size)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void copyLessCommand(f.name, `file:${f.name}`);
                      }}
                      className={cn(
                        'flex-shrink-0 p-1 rounded transition-opacity',
                        wasCopied
                          ? 'opacity-100 text-app-success'
                          : 'opacity-0 group-hover:opacity-100 text-app-text-muted hover:text-app-accent hover:bg-app-accent/10'
                      )}
                      title={wasCopied ? '복사됨!' : '이 파일 less 명령 복사'}
                    >
                      {wasCopied ? <Check size={12} /> : <Clipboard size={12} />}
                    </button>
                  </div>
                );
              })
            )}
          </nav>
        </aside>

        {/* 우측 — 라이브 tail */}
        <div className="flex-1 flex flex-col min-w-0">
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
          {!activeFileName ? (
            <div className="flex-1 flex items-center justify-center text-sm text-app-text-muted">
              왼쪽에서 파일을 선택하세요.
            </div>
          ) : (
            <>
              {/* 활성 파일명 헤더 */}
              <div className="px-3 py-1 bg-app-bg-tertiary border-b border-white/5 text-xs font-mono text-app-text-muted truncate">
                <FileText size={10} className="inline mr-1.5" />
                {activeFileName}
              </div>
              {/* 안내 박스 — 처음 200줄만 표시되는 한계 + 우회로 안내 */}
              {!hintHidden && (
                <div className="px-3 py-2 bg-app-accent/5 border-b border-app-accent/20 text-[11px] text-app-text-muted flex items-start gap-2">
                  <Info size={12} className="text-app-accent flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="text-app-text-primary">
                      처음 200줄만 표시 중 — 더 옛날 라인이 필요하면:
                    </div>
                    <ul className="list-disc list-inside space-y-0.5">
                      <li>
                        Claude에게 <span className="text-app-accent">"오늘 ERROR 분석"</span>{' '}
                        또는 <span className="text-app-accent">"특정 시각 부근 봐줘"</span>
                      </li>
                      <li className="flex items-center gap-1.5 flex-wrap">
                        직접 탐색이 필요하면 →
                        <button
                          type="button"
                          onClick={() =>
                            void copyLessCommand(activeFileName, '__main__')
                          }
                          className={cn(
                            'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] transition-colors',
                            copiedFor === '__main__'
                              ? 'bg-app-success/15 border-app-success/40 text-app-success'
                              : 'bg-app-bg-tertiary border-white/10 hover:border-app-accent/40 hover:text-app-accent text-app-text-primary'
                          )}
                          title="이 파일 less 명령 복사 (별도 터미널에 붙여넣기)"
                        >
                          {copiedFor === '__main__' ? (
                            <Check size={10} />
                          ) : (
                            <Clipboard size={10} />
                          )}
                          {copiedFor === '__main__' ? '복사됨' : 'less 명령 복사'}
                        </button>
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={dismissHint}
                    className="flex-shrink-0 p-0.5 rounded text-app-text-muted hover:text-app-text-primary hover:bg-white/5"
                    title="이 안내 숨기기 (이번 세션 동안)"
                  >
                    <XIcon size={12} />
                  </button>
                </div>
              )}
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
    </div>
  );
}

function formatFileSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/**
 * 활성 연결 + 파일명 → 별도 터미널에서 실행할 less 명령.
 * - SSH 모드: `ssh -p PORT user@host 'less +G /path/to/file'`
 *   ('+G'는 파일 끝부터 보기 — tail 같은 시작점)
 * - 로컬 모드: PowerShell `Get-Content -Wait -Tail 200 "D:\\path\\file"` (Windows에서 less 없을 수 있음)
 */
function buildLessCommand(source: LogSource, fileName: string): string {
  if (source.sourceType === 'ssh_tail') {
    const folder = (source.remoteFolderPath ?? '').replace(/\/$/, '');
    const remotePath = `${folder}/${fileName}`;
    const port = source.sshPort && source.sshPort !== 22 ? `-p ${source.sshPort} ` : '';
    return `ssh ${port}${source.sshUser}@${source.sshHost} 'less +G ${shellQuote(remotePath)}'`;
  }
  // local_file
  const folder = source.folderPath ?? '';
  const fullPath = folder.endsWith('\\') || folder.endsWith('/')
    ? `${folder}${fileName}`
    : `${folder}\\${fileName}`;
  return `powershell -Command "Get-Content -Wait -Tail 200 ${'`"'}${fullPath}${'`"'}"`;
}

function shellQuote(s: string): string {
  return `"${s.replace(/"/g, '\\"')}"`;
}

function formatRelativeTime(mtimeMs: number): string {
  const diff = Date.now() - mtimeMs;
  if (diff < 60_000) return '방금';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}분 전`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}시간 전`;
  return `${Math.floor(diff / 86_400_000)}일 전`;
}
