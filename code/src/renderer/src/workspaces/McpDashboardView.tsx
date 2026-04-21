import { useEffect, useState } from 'react';
import {
  Server,
  CheckCircle,
  AlertCircle,
  XCircle,
  RefreshCw,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Terminal
} from 'lucide-react';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import { useConnectionStore, selectConnections } from '@renderer/stores/connectionStore';
import { useClaudeStore } from '@renderer/stores/claudeStore';
import { cn } from '@renderer/lib/utils';
import type { ClaudeStatus } from '@shared/types';

/**
 * MCP 대시보드 + 상태 진단 (03-UI_설계.md §4.4, FR-3, FR-8)
 */

interface StatusItem {
  label: string;
  status: 'ok' | 'warn' | 'error' | 'unknown';
  detail: string;
  action?: string;
}

const statusIcons = {
  ok: <CheckCircle size={14} className="text-app-success" />,
  warn: <AlertCircle size={14} className="text-app-warning" />,
  error: <XCircle size={14} className="text-app-danger" />,
  unknown: <Server size={14} className="text-app-text-muted" />
};

export default function McpDashboardView(): JSX.Element {
  const active = useProjectStore(selectActiveProject);
  // connectionStore 구독: 정보 탭에서 추가/수정/삭제 시 즉시 반영
  const connections = useConnectionStore(selectConnections(active?.id ?? null));
  const loadConnections = useConnectionStore((s) => s.load);
  const [items, setItems] = useState<StatusItem[]>([]);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!active) return;
    void loadConnections(active.id);
  }, [active?.id, loadConnections]);

  const runDiagnosis = async (): Promise<void> => {
    if (!active) return;
    setChecking(true);
    const results: StatusItem[] = [];

    // 1. 코드 경로 확인
    if (!active.codePathFrontend && !active.codePathBackend) {
      results.push({
        label: '코드 경로',
        status: 'error',
        detail: '프론트엔드/백엔드 코드 경로가 설정되지 않았습니다.',
        action: '"정보" 탭에서 코드 경로를 설정하세요.'
      });
    } else {
      results.push({
        label: '코드 경로',
        status: 'ok',
        detail: `${active.codePathFrontend || active.codePathBackend}`
      });
    }

    // 2. DB 연결 확인
    if (connections.length === 0) {
      results.push({
        label: 'DB 연결',
        status: 'warn',
        detail: '등록된 DB 연결이 없습니다.',
        action: '"정보" 탭에서 DB 연결을 추가하세요.'
      });
    } else {
      for (const conn of connections) {
        try {
          const testResult = await window.api.connection.test({
            dbType: conn.dbType,
            host: conn.host,
            port: conn.port,
            username: conn.username,
            password: '', // 빈 문자열 → main이 existingId로 keytar 비번 자동 사용
            databaseName: conn.databaseName,
            existingId: conn.id
          });
          results.push({
            label: `DB: ${conn.alias}`,
            status: testResult.ok ? 'ok' : 'error',
            detail: testResult.ok
              ? `${testResult.serverVersion} (${testResult.latencyMs}ms)`
              : testResult.error || '연결 실패',
            action: testResult.ok ? undefined : '연결 정보를 확인하세요.'
          });
        } catch {
          results.push({
            label: `DB: ${conn.alias}`,
            status: 'error',
            detail: '연결 테스트 실패',
            action: '연결 정보를 확인하세요.'
          });
        }
      }
    }

    // Claude CLI 항목은 별도 ClaudeStatusCard 컴포넌트로 분리 (상단 표시)

    // 4. 기본 웹 URL
    if (active.defaultWebUrl) {
      results.push({
        label: '웹 URL',
        status: 'ok',
        detail: active.defaultWebUrl
      });
    } else {
      results.push({
        label: '웹 URL',
        status: 'warn',
        detail: '기본 웹 URL이 설정되지 않았습니다.',
        action: '"정보" 탭에서 설정하세요.'
      });
    }

    setItems(results);
    setChecking(false);
  };

  useEffect(() => {
    if (active) runDiagnosis();
  }, [active?.id, connections.length]);

  if (!active) {
    return <div className="panel-empty">프로젝트를 선택하세요.</div>;
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold text-app-text-primary">상태 진단</h2>
        <button
          type="button"
          onClick={runDiagnosis}
          disabled={checking}
          className="btn-secondary text-xs"
        >
          <RefreshCw size={12} className={checking ? 'animate-spin' : ''} />
          재검사
        </button>
      </div>

      {/* Claude CLI 진단 카드 (FR-10.6) — 가장 상단, 시인성 우선 */}
      <ClaudeStatusCard />

      <div className="space-y-2">
        <h3 className="form-section-title">프로젝트 진단</h3>
        {items.map((item, i) => (
          <div
            key={i}
            className="flex items-start gap-3 p-3 bg-app-bg-tertiary rounded-lg border border-white/5"
          >
            <div className="mt-0.5">{statusIcons[item.status]}</div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-app-text-primary">{item.label}</div>
              <div className="text-xs text-app-text-muted mt-0.5">{item.detail}</div>
              {item.action && (
                <div className="text-xs text-app-accent mt-1">→ {item.action}</div>
              )}
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="text-xs text-app-text-muted text-center py-8">
            진단 실행 중...
          </div>
        )}
      </div>
    </div>
  );
}

// ── Claude CLI 진단 카드 ──

const STATUS_META: Record<
  ClaudeStatus,
  { label: string; color: string; bgColor: string; icon: JSX.Element }
> = {
  authenticated: {
    label: '인증됨',
    color: 'text-app-success',
    bgColor: 'bg-app-success/10 border-app-success/30',
    icon: <CheckCircle size={14} />
  },
  installed: {
    label: '설치됨 (인증 미확인)',
    color: 'text-app-warning',
    bgColor: 'bg-app-warning/10 border-app-warning/30',
    icon: <AlertCircle size={14} />
  },
  not_authenticated: {
    label: '인증 필요',
    color: 'text-app-warning',
    bgColor: 'bg-app-warning/10 border-app-warning/30',
    icon: <KeyRound size={14} />
  },
  not_installed: {
    label: '미설치',
    color: 'text-app-danger',
    bgColor: 'bg-app-danger/10 border-app-danger/30',
    icon: <XCircle size={14} />
  },
  installing: {
    label: '설치 중...',
    color: 'text-app-accent',
    bgColor: 'bg-app-accent/10 border-app-accent/30',
    icon: <Loader2 size={14} className="animate-spin" />
  },
  version_too_low: {
    label: '버전 낮음',
    color: 'text-app-warning',
    bgColor: 'bg-app-warning/10 border-app-warning/30',
    icon: <AlertCircle size={14} />
  },
  error: {
    label: '오류',
    color: 'text-app-danger',
    bgColor: 'bg-app-danger/10 border-app-danger/30',
    icon: <XCircle size={14} />
  },
  unknown: {
    label: '확인 중...',
    color: 'text-app-text-muted',
    bgColor: 'bg-app-bg-tertiary border-white/5',
    icon: <Loader2 size={14} className="animate-spin" />
  }
};

function ClaudeStatusCard(): JSX.Element {
  const status = useClaudeStore((s) => s.status);
  const installLog = useClaudeStore((s) => s.installLog);
  const lastVerify = useClaudeStore((s) => s.lastVerify);
  const loading = useClaudeStore((s) => s.loading);
  const refresh = useClaudeStore((s) => s.refresh);
  const install = useClaudeStore((s) => s.install);
  const verifyAuth = useClaudeStore((s) => s.verifyAuth);
  const openLoginGuide = useClaudeStore((s) => s.openLoginGuide);
  const clearInstallLog = useClaudeStore((s) => s.clearInstallLog);

  const cur = status?.status ?? 'unknown';
  const meta = STATUS_META[cur];
  const isInstalling = cur === 'installing';
  const canInstall = cur === 'not_installed' || cur === 'version_too_low';
  const canVerifyAuth =
    cur === 'installed' || cur === 'authenticated' || cur === 'not_authenticated';

  return (
    <div className={cn('p-4 rounded-lg border space-y-3', meta.bgColor)}>
      <div className="flex items-start gap-3">
        <div className={cn('mt-0.5', meta.color)}>{meta.icon}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-app-text-primary">Claude Code CLI</h3>
            <span className={cn('text-xs font-medium', meta.color)}>{meta.label}</span>
            {status?.version && (
              <span className="text-[10px] font-mono bg-white/5 px-1.5 py-0.5 rounded text-app-text-muted">
                v{status.version}
              </span>
            )}
          </div>
          {status?.cliPath && (
            <div className="text-[10px] text-app-text-muted mt-1 font-mono truncate" title={status.cliPath}>
              {status.cliPath}
            </div>
          )}
          {status?.error && (
            <div className="text-xs text-app-danger mt-1">{status.error}</div>
          )}
          {status?.checkedAt && (
            <div className="text-[10px] text-app-text-muted mt-1">
              마지막 확인: {formatRelative(status.checkedAt)}
            </div>
          )}
        </div>
      </div>

      {/* 액션 버튼들 */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading || isInstalling}
          className="btn-secondary text-xs"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          재확인
        </button>
        {canInstall && (
          <button
            type="button"
            onClick={() => void install()}
            disabled={isInstalling}
            className="btn-primary text-xs"
          >
            <Download size={12} />
            {cur === 'version_too_low' ? '업데이트' : '자동 설치'}
          </button>
        )}
        {canVerifyAuth && (
          <button
            type="button"
            onClick={() => void verifyAuth()}
            disabled={loading || isInstalling}
            className="btn-secondary text-xs"
            title="간단한 ping을 보내 인증 상태 확인"
          >
            <KeyRound size={12} />
            인증 확인
          </button>
        )}
        <button
          type="button"
          onClick={() => void openLoginGuide()}
          className="btn-ghost text-xs"
        >
          <ExternalLink size={12} />
          공식 가이드
        </button>
      </div>

      {/* 인증 검증 결과 */}
      {lastVerify && (
        <div
          className={cn(
            'text-xs px-2 py-1 rounded',
            lastVerify.ok
              ? 'bg-app-success/10 text-app-success'
              : 'bg-app-danger/10 text-app-danger'
          )}
        >
          {lastVerify.ok ? '✓' : '✗'} {lastVerify.message}
        </div>
      )}

      {/* 설치 진행 로그 */}
      {(isInstalling || installLog.length > 0) && (
        <div className="bg-black/30 border border-white/5 rounded p-2 space-y-1">
          <div className="flex items-center justify-between">
            <div className="text-[10px] text-app-text-muted flex items-center gap-1">
              <Terminal size={10} />
              설치 로그
            </div>
            {!isInstalling && installLog.length > 0 && (
              <button
                type="button"
                onClick={clearInstallLog}
                className="text-[10px] text-app-text-muted hover:text-app-text-primary"
              >
                지우기
              </button>
            )}
          </div>
          <pre className="text-[10px] font-mono text-app-text-primary/80 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
            {installLog.length > 0 ? installLog.join('') : '(로그 없음)'}
          </pre>
        </div>
      )}
    </div>
  );
}

function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 5000) return '방금';
  if (diff < 60_000) return `${Math.floor(diff / 1000)}초 전`;
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}분 전`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)}시간 전`;
  return new Date(ts).toLocaleString();
}
