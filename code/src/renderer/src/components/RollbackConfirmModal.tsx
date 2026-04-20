import { useState, useEffect, useRef } from 'react';
import { X, AlertTriangle, RotateCcw, Loader2 } from 'lucide-react';

interface Props {
  /** 모달 제목 (예: "이 파일을 되돌리시겠습니까?") */
  title: string;
  /** 본문 설명 */
  description: string;
  /** 운영 브랜치 등으로 추가 확인이 필요한 경우, 사용자가 타이핑해야 할 토큰 (예: 폴더명) */
  requireTypingToken?: string;
  /** 추가 경고 메시지 (예: "이 작업은 되돌릴 수 없습니다.") */
  extraWarning?: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

/**
 * 코드 롤백 확인 다이얼로그 (FR-11.5, 11.6, 11.8).
 * - 일반 모드: 단순 [취소][되돌리기] 버튼
 * - 운영 브랜치 또는 위험 작업: requireTypingToken 입력 강제
 */
export default function RollbackConfirmModal({
  title,
  description,
  requireTypingToken,
  extraWarning,
  onClose,
  onConfirm
}: Props): JSX.Element {
  const [typed, setTyped] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (requireTypingToken) inputRef.current?.focus();
  }, [requireTypingToken]);

  const tokenOk = !requireTypingToken || typed === requireTypingToken;

  const handleConfirm = async (): Promise<void> => {
    if (!tokenOk || submitting) return;
    setSubmitting(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title flex items-center gap-2">
            <AlertTriangle size={16} className="text-app-warning" />
            {title}
          </h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <p className="text-sm text-app-text-primary whitespace-pre-wrap">{description}</p>

          {extraWarning && (
            <div className="flex items-start gap-2 text-xs text-app-danger bg-app-danger/10 border border-app-danger/30 rounded p-2">
              <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
              <span className="whitespace-pre-wrap">{extraWarning}</span>
            </div>
          )}

          {requireTypingToken && (
            <div className="space-y-1.5">
              <label className="block text-xs text-app-text-muted">
                계속하려면 <span className="text-app-danger font-mono font-semibold">{requireTypingToken}</span>{' '}
                를 정확히 입력하세요.
              </label>
              <input
                ref={inputRef}
                type="text"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={requireTypingToken}
                className="input-field-mono"
                autoComplete="off"
                spellCheck={false}
              />
              {typed && !tokenOk && (
                <div className="text-xs text-app-danger">입력이 일치하지 않습니다.</div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={submitting}>
            취소
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={handleConfirm}
            disabled={!tokenOk || submitting}
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
            되돌리기
          </button>
        </div>
      </div>
    </div>
  );
}
