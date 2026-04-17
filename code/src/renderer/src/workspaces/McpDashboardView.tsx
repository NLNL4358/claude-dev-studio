import { useEffect, useState } from 'react';
import { Server, CheckCircle, AlertCircle, XCircle, RefreshCw } from 'lucide-react';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import type { DbConnection } from '@shared/types';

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
  const [connections, setConnections] = useState<DbConnection[]>([]);
  const [items, setItems] = useState<StatusItem[]>([]);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!active) return;
    window.api.connection.list(active.id).then(setConnections);
  }, [active?.id]);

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
            password: '(keytar)', // 실 테스트는 main에서 비밀번호 로드
            databaseName: conn.databaseName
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

    // 3. Claude Code CLI 확인
    results.push({
      label: 'Claude Code CLI',
      status: 'unknown',
      detail: '설치 여부 확인은 세션 시작 시 수행됩니다.',
      action: '오른쪽 채팅 패널에서 ▶ 버튼으로 확인하세요.'
    });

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
    return <div className="text-app-text-muted text-sm">프로젝트를 선택하세요.</div>;
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold text-app-text-primary">상태 진단</h2>
        <button
          type="button"
          onClick={runDiagnosis}
          disabled={checking}
          className="inline-flex items-center gap-1 text-xs bg-app-bg-tertiary border border-white/5 rounded px-3 py-1.5 hover:bg-white/5 disabled:opacity-50"
        >
          <RefreshCw size={12} className={checking ? 'animate-spin' : ''} />
          재검사
        </button>
      </div>

      <div className="space-y-2">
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
