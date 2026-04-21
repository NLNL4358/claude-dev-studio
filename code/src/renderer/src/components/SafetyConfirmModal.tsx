import { useState, useEffect, useRef } from 'react';
import { X, AlertTriangle, ShieldAlert, Bot, User } from 'lucide-react';

export interface SafetyConfirmRequest {
  requestId: string;
  level: 'critical' | 'high' | 'medium' | 'low' | 'safe';
  reason: string;
  sql: string;
  connectionAlias: string;
  databaseName: string;
  environment: string;
  /** prod 환경이면 DB명 재입력 강제 */
  requireDbName: boolean;
  /** 'user' = SQL 에디터, 'claude' = MCP 도구 */
  source: 'user' | 'claude';
}

interface Props {
  request: SafetyConfirmRequest;
  onResolve: (approved: boolean, typedDbName?: string) => void;
}

const levelStyle: Record<SafetyConfirmRequest['level'], { label: string; cls: string }> = {
  critical: { label: 'CRITICAL (위험)', cls: 'text-app-danger bg-app-danger/15 border-app-danger/40' },
  high: { label: 'HIGH (높음)', cls: 'text-app-danger bg-app-danger/10 border-app-danger/30' },
  medium: { label: 'MEDIUM (중간)', cls: 'text-app-warning bg-app-warning/10 border-app-warning/30' },
  low: { label: 'LOW (낮음)', cls: 'text-app-warning bg-app-warning/5 border-app-warning/20' },
  safe: { label: 'SAFE (안전)', cls: 'text-app-success bg-app-success/5 border-app-success/20' }
};

/**
 * 위험 SQL 실행 확인 다이얼로그 (Phase 24, FR-12.7).
 * - critical/high (또는 prod의 medium) 쿼리 실행 전 사용자 확인
 * - prod 환경이면 DB명을 정확히 다시 입력해야 승인 가능
 * - source가 'claude'면 Claude의 MCP 도구가 호출했음을 명시
 */
export default function SafetyConfirmModal({ request, onResolve }: Props): JSX.Element {
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const dbNameOk = !request.requireDbName || typed === request.databaseName;
  const style = levelStyle[request.level];

  useEffect(() => {
    setTyped('');
    if (request.requireDbName) {
      inputRef.current?.focus();
    }
  }, [request.requestId, request.requireDbName]);

  const handleApprove = (): void => {
    if (!dbNameOk) return;
    onResolve(true, request.requireDbName ? typed : undefined);
  };
  const handleReject = (): void => onResolve(false);

  return (
    <div className="modal-overlay" onClick={handleReject}>
      <div className="modal-card modal-card-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title flex items-center gap-2">
            <ShieldAlert size={18} className="text-app-danger" />
            위험 쿼리 실행 확인
          </h2>
          <button type="button" className="modal-close" onClick={handleReject} aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body space-y-3">
          {/* 출처 + 위험도 */}
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                request.source === 'claude'
                  ? 'text-app-accent bg-app-accent/10 border-app-accent/30'
                  : 'text-app-text-primary bg-white/5 border-white/10'
              } flex items-center gap-1`}
            >
              {request.source === 'claude' ? <Bot size={11} /> : <User size={11} />}
              {request.source === 'claude' ? 'Claude의 MCP 도구가 요청' : '사용자 SQL 에디터'}
            </span>
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${style.cls}`}>
              {style.label}
            </span>
            {request.environment === 'prod' && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded border text-app-danger bg-app-danger/15 border-app-danger/40">
                운영 DB (PROD)
              </span>
            )}
          </div>

          {/* 사유 */}
          <div className="text-sm text-app-text-primary">{request.reason}</div>

          {/* 연결 정보 */}
          <div className="text-xs text-app-text-muted grid grid-cols-[80px_1fr] gap-x-2 gap-y-1">
            <span>연결</span>
            <span className="font-mono text-app-text-primary">{request.connectionAlias}</span>
            <span>DB</span>
            <span className="font-mono text-app-text-primary">{request.databaseName}</span>
            <span>환경</span>
            <span className="font-mono text-app-text-primary">{request.environment}</span>
          </div>

          {/* SQL */}
          <div className="space-y-1">
            <div className="text-[10px] uppercase text-app-text-muted tracking-wider">SQL</div>
            <pre className="text-xs font-mono bg-app-bg-secondary border border-white/10 rounded p-2 max-h-48 overflow-auto whitespace-pre-wrap break-all text-app-text-primary">
              {request.sql}
            </pre>
          </div>

          {/* prod 추가 확인 */}
          {request.requireDbName && (
            <div className="flex items-start gap-2 text-xs text-app-danger bg-app-danger/10 border border-app-danger/30 rounded p-2">
              <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
              <div className="space-y-1.5 flex-1">
                <div>
                  운영 DB(PROD)입니다. 계속하려면 DB명{' '}
                  <span className="font-mono font-semibold">{request.databaseName}</span> 을(를) 정확히
                  입력하세요.
                </div>
                <input
                  ref={inputRef}
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={request.databaseName}
                  className="input-field-mono"
                  autoComplete="off"
                  spellCheck={false}
                />
                {typed && !dbNameOk && (
                  <div className="text-app-danger">입력이 일치하지 않습니다.</div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={handleReject}>
            거부
          </button>
          <button type="button" className="btn-danger" onClick={handleApprove} disabled={!dbNameOk}>
            <ShieldAlert size={14} />
            실행 승인
          </button>
        </div>
      </div>
    </div>
  );
}
