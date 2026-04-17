import { useState, useEffect, useRef } from 'react';
import { X, Plus } from 'lucide-react';

interface Props {
  onClose: () => void;
  onSubmit: (name: string) => void | Promise<void>;
}

export default function NewProjectModal({ onClose, onSubmit }: Props): JSX.Element {
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = async (): Promise<void> => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">새 프로젝트</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <label className="block">
            <span className="input-label">프로젝트 이름</span>
            <input
              ref={inputRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="예: 웹쇼핑몰"
              className="input-field"
              disabled={submitting}
            />
          </label>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={submitting}>
            취소
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleSubmit}
            disabled={submitting || !name.trim()}
          >
            <Plus size={14} />
            생성
          </button>
        </div>
      </div>
    </div>
  );
}
