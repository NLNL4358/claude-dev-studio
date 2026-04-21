import { useState, useEffect, useCallback } from 'react';
import { Database, Play, Clock, Table2, Columns3 } from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import { useConnectionStore, selectConnections } from '@renderer/stores/connectionStore';
import type { QueryHistoryEntry } from '@shared/types';

/**
 * DB 뷰어 (03-UI_설계.md §4.2, FR-6)
 * L1: 테이블 목록 / 구조 / SQL 에디터 / 결과
 * L2: 쿼리 히스토리
 */

type SubTab = 'explorer' | 'history';

/** Claude가 실행한 쿼리/결과를 ExplorerPane에 전달하기 위한 임시 store (간단 모듈 변수 + 리스너) */
type ClaudeQueryEvent = {
  connectionId: string;
  sql: string;
  result: { rows: Record<string, unknown>[]; fields: string[]; executionTimeMs: number };
};
const claudeQueryListeners = new Set<(e: ClaudeQueryEvent) => void>();
function onClaudeQueryEvent(cb: (e: ClaudeQueryEvent) => void): () => void {
  claudeQueryListeners.add(cb);
  return () => claudeQueryListeners.delete(cb);
}

export default function DbViewerView(): JSX.Element {
  const active = useProjectStore(selectActiveProject);
  // connectionStore 구독: 정보 탭에서 추가/수정/삭제 시 즉시 반영
  const connections = useConnectionStore(selectConnections(active?.id ?? null));
  const loadConnections = useConnectionStore((s) => s.load);
  const [activeConnId, setActiveConnId] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('explorer');

  // 프로젝트 활성화 시 최신 연결 목록 로드 (정보 탭을 안 열어본 경우 대비)
  useEffect(() => {
    if (!active) return;
    void loadConnections(active.id);
  }, [active?.id, loadConnections]);

  // connections 변경 시 첫 연결 자동 선택 (선택된 게 없거나 목록에서 사라졌을 때)
  useEffect(() => {
    if (connections.length === 0) {
      if (activeConnId !== null) setActiveConnId(null);
      return;
    }
    if (!activeConnId || !connections.some((c) => c.id === activeConnId)) {
      setActiveConnId(connections[0].id);
    }
  }, [connections, activeConnId]);

  // Claude 쿼리 이벤트 — 해당 연결로 전환 + ExplorerPane으로 전달
  useEffect(() => {
    window.api.ui.onClaudeQuery((payload) => {
      setActiveConnId(payload.connectionId);
      setSubTab('explorer');
      // ExplorerPane이 마운트된 후 전달되도록 setTimeout(0)
      setTimeout(() => {
        for (const cb of claudeQueryListeners) {
          cb({
            connectionId: payload.connectionId,
            sql: payload.sql,
            result: payload.result
          });
        }
      }, 0);
    });
  }, []);

  if (!active) {
    return <div className="panel-empty">프로젝트를 선택하세요.</div>;
  }

  if (connections.length === 0) {
    return (
      <div className="panel-empty space-y-2">
        <p>등록된 DB 연결이 없습니다.</p>
        <p className="text-xs">"정보" 탭에서 DB 연결을 추가하세요. (Phase 7 UI 확장 예정)</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full -m-6">
      {/* 상단: 연결 선택 + 서브 탭 */}
      <div className="flex items-center gap-3 px-4 py-2 bg-app-bg-secondary border-b border-white/5">
        <select
          value={activeConnId ?? ''}
          onChange={(e) => setActiveConnId(e.target.value)}
          className="bg-app-bg-tertiary text-sm border border-white/5 rounded px-2 py-1"
        >
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.alias} ({c.dbType})
            </option>
          ))}
        </select>

        <div className="flex gap-1 ml-auto">
          <button
            type="button"
            onClick={() => setSubTab('explorer')}
            className={cn(
              'text-xs px-2 py-1 rounded',
              subTab === 'explorer' ? 'bg-app-accent/15 text-app-accent' : 'text-app-text-muted hover:bg-white/5'
            )}
          >
            <Table2 size={12} className="inline mr-1" />
            탐색
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={cn(
              'text-xs px-2 py-1 rounded',
              subTab === 'history' ? 'bg-app-accent/15 text-app-accent' : 'text-app-text-muted hover:bg-white/5'
            )}
          >
            <Clock size={12} className="inline mr-1" />
            히스토리
          </button>
        </div>
      </div>

      {/* 콘텐츠 */}
      <div className="flex-1 overflow-auto">
        {activeConnId && subTab === 'explorer' && <ExplorerPane connId={activeConnId} />}
        {activeConnId && subTab === 'history' && <HistoryPane connId={activeConnId} />}
      </div>
    </div>
  );
}

// ── L1: Explorer ──

function ExplorerPane({ connId }: { connId: string }): JSX.Element {
  const [tables, setTables] = useState<{ name: string }[]>([]);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [tableFilter, setTableFilter] = useState('');
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [columns, setColumns] = useState<{ name: string; type: string; nullable: boolean; isPrimaryKey: boolean }[]>([]);
  const [sql, setSql] = useState('');
  const [result, setResult] = useState<{ rows: Record<string, unknown>[]; fields: string[]; executionTimeMs: number; error?: string } | null>(null);
  const [running, setRunning] = useState(false);

  const visibleTables = tableFilter.trim()
    ? tables.filter((t) => t.name.toLowerCase().includes(tableFilter.toLowerCase()))
    : tables;

  useEffect(() => {
    setTablesLoading(true);
    setTablesError(null);
    setTables([]);
    window.api.db
      .tables(connId)
      .then((t) => {
        setTables(t);
        setTablesLoading(false);
      })
      .catch((err: Error) => {
        setTablesError(err?.message ?? String(err));
        setTablesLoading(false);
      });
  }, [connId]);

  // Claude가 실행한 쿼리 → SQL 에디터 + 결과 패널에 자동 반영
  useEffect(() => {
    return onClaudeQueryEvent((e) => {
      if (e.connectionId !== connId) return;
      setSql(e.sql);
      setResult({ ...e.result, error: undefined });
    });
  }, [connId]);

  useEffect(() => {
    if (selectedTable) {
      window.api.db.columns(connId, selectedTable).then(setColumns);
    }
  }, [connId, selectedTable]);

  const runQuery = useCallback(async () => {
    if (!sql.trim()) return;
    setRunning(true);
    const res = await window.api.db.query(connId, sql.trim());
    setResult(res);
    setRunning(false);
  }, [connId, sql]);

  return (
    <div className="flex h-full">
      {/* 왼쪽: 테이블 트리 */}
      <div className="w-56 border-r border-white/5 flex flex-col">
        <div className="px-2 pt-2 pb-1 flex items-center justify-between">
          <div className="text-[10px] uppercase text-app-text-muted">
            테이블 {tables.length > 0 && (
              <span className="text-app-text-muted/70">
                ({visibleTables.length}{tableFilter && `/${tables.length}`})
              </span>
            )}
          </div>
        </div>
        <div className="px-2 pb-1">
          <input
            type="text"
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value)}
            placeholder="검색 (예: scho)"
            className="w-full bg-app-bg-tertiary text-xs border border-white/5 rounded px-2 py-1 placeholder:text-app-text-muted focus:outline-none focus:border-app-accent/50"
          />
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
        {visibleTables.map((t) => (
          <button
            key={t.name}
            type="button"
            onClick={() => {
              setSelectedTable(t.name);
              setSql(`SELECT * FROM ${t.name} LIMIT 100`);
            }}
            className={cn(
              'flex items-center gap-1 w-full px-2 py-1 text-xs rounded',
              selectedTable === t.name ? 'bg-app-accent/15 text-app-accent' : 'text-app-text-primary/80 hover:bg-white/5'
            )}
          >
            <Database size={10} />
            {t.name}
          </button>
        ))}
        {tablesLoading && (
          <div className="text-[10px] text-app-text-muted px-1">로드 중...</div>
        )}
        {tablesError && (
          <div className="px-1 py-2 space-y-1">
            <div className="text-[10px] text-app-danger font-medium">연결 실패</div>
            <div className="text-[10px] text-app-text-muted whitespace-pre-wrap break-words">
              {tablesError}
            </div>
          </div>
        )}
        {!tablesLoading && !tablesError && tables.length === 0 && (
          <div className="text-[10px] text-app-text-muted px-1">테이블이 없습니다.</div>
        )}
        {!tablesLoading && !tablesError && tables.length > 0 && visibleTables.length === 0 && (
          <div className="text-[10px] text-app-text-muted px-1">
            "{tableFilter}" 일치 없음
          </div>
        )}
        </div>
      </div>

      {/* 오른쪽: 구조 + 쿼리 + 결과 */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* 컬럼 구조 (선택 시) */}
        {selectedTable && columns.length > 0 && (
          <div className="p-3 border-b border-white/5 bg-app-bg-secondary">
            <div className="text-xs text-app-text-muted mb-1">
              <Columns3 size={10} className="inline mr-1" />
              {selectedTable} 구조
            </div>
            <div className="flex flex-wrap gap-2">
              {columns.map((c) => (
                <span
                  key={c.name}
                  className={cn(
                    'text-[10px] px-1.5 py-0.5 rounded',
                    c.isPrimaryKey ? 'bg-app-accent/20 text-app-accent' : 'bg-white/5 text-app-text-primary/70'
                  )}
                >
                  {c.name} <span className="text-app-text-muted">{c.type}</span>
                  {c.isPrimaryKey && ' PK'}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* SQL 에디터 */}
        <div className="p-3 border-b border-white/5">
          <textarea
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            rows={3}
            className="input-textarea font-mono text-xs"
            placeholder="SELECT * FROM ..."
          />
          <div className="flex items-center gap-2 mt-2">
            <button
              type="button"
              onClick={runQuery}
              disabled={running || !sql.trim()}
              className="btn-primary text-xs px-3 py-1.5"
            >
              <Play size={10} />
              {running ? '실행 중...' : '실행'}
            </button>
            {result && !result.error && (
              <span className="text-[10px] text-app-text-muted">
                {result.rows.length}행 · {result.executionTimeMs}ms
              </span>
            )}
            {result?.error && (
              <span className="text-[10px] text-app-danger">{result.error}</span>
            )}
          </div>
        </div>

        {/* 결과 테이블 */}
        {result && result.rows.length > 0 && (
          <div className="flex-1 overflow-auto p-2">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr>
                  {result.fields.map((f) => (
                    <th key={f} className="table-header-cell">
                      {f}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, i) => (
                  <tr key={i} className="hover:bg-white/[0.02]">
                    {result.fields.map((f) => (
                      <td key={f} className="px-2 py-1 border-b border-white/[0.03] whitespace-nowrap max-w-[300px] truncate">
                        {row[f] === null ? <span className="text-app-text-muted italic">NULL</span> : String(row[f])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── L2: History ──

function HistoryPane({ connId }: { connId: string }): JSX.Element {
  const [entries, setEntries] = useState<QueryHistoryEntry[]>([]);

  useEffect(() => {
    window.api.db.history(connId, 50).then(setEntries);
  }, [connId]);

  if (entries.length === 0) {
    return (
      <div className="text-app-text-muted text-xs text-center py-8">
        쿼리 실행 기록이 없습니다.
      </div>
    );
  }

  return (
    <div className="p-3 space-y-2">
      <div className="text-xs text-app-text-muted mb-2">최근 쿼리 ({entries.length}건)</div>
      {entries.map((e) => (
        <div key={e.id} className="bg-app-bg-tertiary rounded p-2 text-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-app-text-muted">
              {new Date(e.executedAt).toLocaleTimeString()}
            </span>
            <span className={cn(
              'px-1.5 py-0.5 rounded text-[10px]',
              e.status === 'success' ? 'bg-app-success/20 text-app-success' : 'bg-app-danger/20 text-app-danger'
            )}>
              {e.status === 'success' ? '성공' : '실패'}
            </span>
          </div>
          <pre className="font-mono text-[10px] bg-black/20 rounded p-1.5 overflow-x-auto whitespace-pre-wrap">
            {e.queryText}
          </pre>
          {e.affectedRows !== null && (
            <div className="text-app-text-muted text-[10px]">
              영향: {e.affectedRows}행 · {e.durationMs}ms
            </div>
          )}
          {e.errorMessage && (
            <div className="text-app-danger text-[10px]">{e.errorMessage}</div>
          )}
        </div>
      ))}
    </div>
  );
}
