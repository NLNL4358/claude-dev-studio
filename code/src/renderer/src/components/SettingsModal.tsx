import { useEffect, useState } from 'react';
import {
  X,
  Settings as SettingsIcon,
  KeyRound,
  Loader2,
  ExternalLink,
  Trash2,
  Save,
  ShieldCheck,
  AlertCircle
} from 'lucide-react';
import type { ClaudeStatusInfo } from '@shared/types';

interface Props {
  onClose: () => void;
}

/**
 * 전역 설정 모달 (Phase 17, 03-UI_설계.md §4.5).
 * 현재는 "Claude" 탭만 — CLI 경로/인증 모드/API 키 입력.
 * 향후 외부 에디터, 테마 등 추가될 예정.
 */
export default function SettingsModal({ onClose }: Props): JSX.Element {
  const [status, setStatus] = useState<ClaudeStatusInfo | null>(null);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    void window.api.claude.getStatus().then(setStatus);
    void window.api.claude.getApiKeyStatus().then((r) => setHasKey(r.hasKey));
  }, []);

  const handleSave = async (): Promise<void> => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await window.api.claude.setApiKey(apiKeyInput);
      if (res.ok) {
        setApiKeyInput('');
        setHasKey(true);
        setFeedback({ type: 'ok', text: 'API 키 저장 완료. 다음 채팅 세션부터 적용됩니다.' });
      } else {
        setFeedback({ type: 'err', text: res.error ?? '저장 실패' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async (): Promise<void> => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await window.api.claude.clearApiKey();
      if (res.ok) {
        setHasKey(false);
        setFeedback({
          type: 'ok',
          text: 'API 키 삭제 완료. OAuth(claude login) 인증으로 전환됩니다.'
        });
      } else {
        setFeedback({ type: 'err', text: '삭제 실패 또는 키 없음' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async (): Promise<void> => {
    setVerifying(true);
    setFeedback(null);
    try {
      const result = await window.api.claude.verifyAuth();
      if (result.status === 'authenticated') {
        setFeedback({
          type: 'ok',
          text: `인증 확인됨 (모드: ${result.mode ?? 'unknown'})`
        });
      } else if (result.status === 'not_authenticated') {
        setFeedback({
          type: 'err',
          text: '인증되지 않았습니다. API 키를 입력하거나 claude login을 실행하세요.'
        });
      } else {
        setFeedback({ type: 'err', text: result.error ?? '확인 실패' });
      }
      // 상태 다시 로드
      void window.api.claude.getStatus().then(setStatus);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title flex items-center gap-2">
            <SettingsIcon size={16} />
            설정
          </h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body space-y-4">
          {/* Claude 섹션 — v0.2는 이 탭만 */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-app-text-muted uppercase tracking-wider">
              Claude Code
            </h3>

            {/* CLI 상태 */}
            <div className="text-xs text-app-text-muted grid grid-cols-[100px_1fr] gap-x-2 gap-y-1.5">
              <span>CLI 경로</span>
              <span className="font-mono text-app-text-primary break-all">
                {status?.cliPath ?? '(감지 중)'}
              </span>
              <span>버전</span>
              <span className="font-mono text-app-text-primary">
                {status?.version ?? '-'}
              </span>
              <span>인증 상태</span>
              <span className="font-mono text-app-text-primary">
                {status
                  ? `${status.status}${status.authMode ? ` (${status.authMode})` : ''}`
                  : '확인 중...'}
              </span>
            </div>

            {/* API 키 입력 */}
            <div className="space-y-2 border-t border-white/5 pt-3">
              <div className="flex items-center gap-2 text-sm text-app-text-primary">
                <KeyRound size={14} />
                <span className="font-medium">Anthropic API 키</span>
                {hasKey && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-app-success/15 text-app-success border border-app-success/30">
                    저장됨
                  </span>
                )}
              </div>
              <p className="text-[11px] text-app-text-muted leading-relaxed">
                API 키를 저장하면 Claude 세션 spawn 시 ANTHROPIC_API_KEY 환경변수로 주입됩니다.
                저장하지 않으면 OS 키체인의 OAuth(claude login) 인증을 사용합니다.
                <br />
                키는 OS 키체인(Windows 자격 증명 관리자)에 안전하게 저장됩니다.
              </p>
              <div className="flex gap-2">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="sk-ant-..."
                  className="input-field-mono flex-1"
                  autoComplete="off"
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="btn-ghost text-[11px] px-2"
                  onClick={() => setShowKey((v) => !v)}
                  title={showKey ? '숨기기' : '보기'}
                >
                  {showKey ? '숨김' : '표시'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary text-[12px]"
                  onClick={handleSave}
                  disabled={saving || !apiKeyInput.trim()}
                >
                  {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                  저장
                </button>
                {hasKey && (
                  <button
                    type="button"
                    className="btn-danger text-[12px]"
                    onClick={handleClear}
                    disabled={saving}
                  >
                    <Trash2 size={12} />
                    저장된 키 삭제
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ghost text-[12px]"
                  onClick={handleVerify}
                  disabled={verifying}
                >
                  {verifying ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <ShieldCheck size={12} />
                  )}
                  인증 확인
                </button>
                <a
                  href="https://console.anthropic.com/settings/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-ghost text-[12px]"
                  onClick={(e) => {
                    e.preventDefault();
                    void window.open('https://console.anthropic.com/settings/keys', '_blank');
                  }}
                >
                  <ExternalLink size={12} />
                  API 키 발급 페이지
                </a>
              </div>

              {feedback && (
                <div
                  className={
                    feedback.type === 'ok'
                      ? 'text-[11px] text-app-success bg-app-success/10 border border-app-success/30 rounded p-2 flex items-start gap-1.5'
                      : 'text-[11px] text-app-danger bg-app-danger/10 border border-app-danger/30 rounded p-2 flex items-start gap-1.5'
                  }
                >
                  {feedback.type === 'ok' ? (
                    <ShieldCheck size={12} className="mt-0.5 flex-shrink-0" />
                  ) : (
                    <AlertCircle size={12} className="mt-0.5 flex-shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
