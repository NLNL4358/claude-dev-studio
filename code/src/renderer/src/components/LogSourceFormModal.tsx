import { useState } from 'react';
import {
  X,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  FileSearch
} from 'lucide-react';
import { useLogSourceStore } from '@renderer/stores/logSourceStore';
import type { LogSource, LogSourceType, LogTestResult } from '@shared/types';

interface Props {
  projectId: string;
  onClose: () => void;
  onSaved?: () => void;
  /** 수정 모드 — 기존 소스 정보를 받아 편집 */
  existing?: LogSource;
}

interface FormState {
  alias: string;
  sourceType: LogSourceType;
  filePath: string;
  encoding: string;
  description: string;
}

interface SourceTypeOption {
  value: LogSourceType;
  label: string;
  enabled: boolean;
}

const SOURCE_TYPES: SourceTypeOption[] = [
  { value: 'local_file', label: '📁 로컬 파일', enabled: true },
  { value: 'ssh_tail', label: '🌐 SSH 원격 tail (곧 지원)', enabled: false },
  { value: 'http_loki', label: '🔍 Loki (곧 지원)', enabled: false },
  { value: 'http_kibana', label: '🔍 Kibana / Elasticsearch (곧 지원)', enabled: false },
  { value: 'docker', label: '🐳 Docker container (곧 지원)', enabled: false },
  { value: 'k8s', label: '☸ Kubernetes pod (곧 지원)', enabled: false },
  { value: 'win_eventlog', label: '🪟 Windows EventLog (곧 지원)', enabled: false }
];

const COMMON_ENCODINGS = ['utf-8', 'utf-16le', 'cp949', 'euc-kr', 'latin1'];

const initialForm = (): FormState => ({
  alias: '',
  sourceType: 'local_file',
  filePath: '',
  encoding: 'utf-8',
  description: ''
});

const formFromExisting = (s: LogSource): FormState => ({
  alias: s.alias,
  sourceType: s.sourceType,
  filePath: s.filePath ?? '',
  encoding: s.encoding,
  description: s.description ?? ''
});

export default function LogSourceFormModal({
  projectId,
  onClose,
  onSaved,
  existing
}: Props): JSX.Element {
  const create = useLogSourceStore((s) => s.create);
  const update = useLogSourceStore((s) => s.update);
  const test = useLogSourceStore((s) => s.test);

  const isEdit = !!existing;
  const [form, setForm] = useState<FormState>(() =>
    existing ? formFromExisting(existing) : initialForm()
  );
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<LogTestResult | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setTestResult(null);
    setFormError(null);
  };

  const validate = (): string | null => {
    if (!form.alias.trim()) return '별칭을 입력하세요.';
    if (form.sourceType !== 'local_file') {
      return '현재 버전은 로컬 파일만 지원합니다.';
    }
    if (!form.filePath.trim()) return '파일 경로를 입력하세요.';
    if (!/^([a-zA-Z]:[\\/]|[\\/]{2}|\/)/.test(form.filePath)) {
      return '절대 경로만 허용됩니다 (예: D:\\logs\\app.log).';
    }
    return null;
  };

  const handleTest = async (): Promise<void> => {
    const err = validate();
    if (err) {
      setFormError(err);
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const r = await test(form.filePath.trim(), form.encoding || 'utf-8');
      setTestResult(r);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (): Promise<void> => {
    const err = validate();
    if (err) {
      setFormError(err);
      return;
    }
    setSaving(true);
    try {
      if (isEdit && existing) {
        await update(projectId, existing.id, {
          alias: form.alias.trim(),
          sourceType: form.sourceType,
          filePath: form.filePath.trim(),
          encoding: form.encoding,
          description: form.description.trim() || null
        });
      } else {
        await create({
          projectId,
          alias: form.alias.trim(),
          sourceType: form.sourceType,
          filePath: form.filePath.trim(),
          encoding: form.encoding,
          description: form.description.trim() || null
        });
      }
      onSaved?.();
      onClose();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const formatFileSize = (n: number): string => {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title flex items-center gap-2">
            <FileSearch size={16} />
            {isEdit ? '로그 소스 수정' : '로그 소스 추가'}
          </h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body space-y-3">
          {/* 별칭 */}
          <label className="block">
            <span className="input-label">별칭 (한글 가능)</span>
            <input
              type="text"
              value={form.alias}
              onChange={(e) => setField('alias', e.target.value)}
              placeholder="예: 카탈리나 로컬"
              className="input-field"
            />
          </label>

          {/* 소스 타입 */}
          <label className="block">
            <span className="input-label">소스 타입</span>
            <select
              value={form.sourceType}
              onChange={(e) => setField('sourceType', e.target.value as LogSourceType)}
              className="input-field"
            >
              {SOURCE_TYPES.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={!opt.enabled}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* 파일 경로 (local_file 일 때만) */}
          {form.sourceType === 'local_file' && (
            <label className="block">
              <span className="input-label">파일 경로 (절대 경로)</span>
              <input
                type="text"
                value={form.filePath}
                onChange={(e) => setField('filePath', e.target.value)}
                placeholder="D:\tomcat\logs\catalina.out"
                className="input-field-mono"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          )}

          {/* 인코딩 */}
          <label className="block">
            <span className="input-label">
              인코딩 <span className="text-app-text-muted">(한글 레거시 로그는 cp949)</span>
            </span>
            <select
              value={form.encoding}
              onChange={(e) => setField('encoding', e.target.value)}
              className="input-field"
            >
              {COMMON_ENCODINGS.map((enc) => (
                <option key={enc} value={enc}>{enc}</option>
              ))}
            </select>
          </label>

          {/* 설명 */}
          <label className="block">
            <span className="input-label">설명 (선택)</span>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              placeholder="예: 운영 서버 톰캣 메인 로그"
              className="input-field"
            />
          </label>

          {/* 폼 오류 */}
          {formError && (
            <div className="text-xs text-app-danger bg-app-danger/10 border border-app-danger/30 rounded p-2 flex items-start gap-1.5">
              <AlertCircle size={12} className="mt-0.5 flex-shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* 테스트 결과 */}
          {testResult && (
            <div
              className={
                testResult.ok
                  ? 'text-xs bg-app-success/10 border border-app-success/30 rounded p-2 space-y-2'
                  : 'text-xs bg-app-danger/10 border border-app-danger/30 rounded p-2 flex items-start gap-1.5'
              }
            >
              {!testResult.ok && (
                <>
                  <AlertCircle size={12} className="mt-0.5 flex-shrink-0 text-app-danger" />
                  <span className="text-app-danger">{testResult.error}</span>
                </>
              )}
              {testResult.ok && (
                <>
                  <div className="flex items-center gap-1.5 text-app-success font-medium">
                    <CheckCircle2 size={12} />
                    정상 ({formatFileSize(testResult.fileSize ?? 0)})
                  </div>
                  {testResult.preview && testResult.preview.length > 0 && (
                    <div>
                      <div className="text-[10px] uppercase text-app-text-muted tracking-wider mt-1">
                        마지막 5줄 미리보기
                      </div>
                      <pre className="font-mono text-[11px] bg-app-bg-secondary border border-white/10 rounded p-2 max-h-32 overflow-auto whitespace-pre-wrap break-all text-app-text-primary">
                        {testResult.preview.join('\n')}
                      </pre>
                    </div>
                  )}
                  {testResult.detected && (
                    <div className="text-[11px] space-y-0.5">
                      <div className="text-[10px] uppercase text-app-text-muted tracking-wider mt-1">
                        🔍 자동 감지
                      </div>
                      <div className={testResult.detected.timestampPattern ? 'text-app-success' : 'text-app-warning'}>
                        {testResult.detected.timestampPattern
                          ? `✅ 타임스탬프: ${testResult.detected.timestampPattern}`
                          : '⚠ 타임스탬프 패턴 미감지'}
                      </div>
                      <div className={testResult.detected.levelPattern ? 'text-app-success' : 'text-app-warning'}>
                        {testResult.detected.levelPattern
                          ? `✅ 레벨: ${testResult.detected.levelPattern}`
                          : '⚠ 레벨 패턴 미감지'}
                      </div>
                      <div className={testResult.detected.multilineDetected ? 'text-app-success' : 'text-app-text-muted'}>
                        {testResult.detected.multilineDetected
                          ? '✅ 멀티라인 감지됨 (스택트레이스 등)'
                          : '· 멀티라인 미감지'}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-ghost"
            onClick={handleTest}
            disabled={testing || form.sourceType !== 'local_file'}
          >
            {testing ? <Loader2 size={14} className="animate-spin" /> : <FileSearch size={14} />}
            연결 테스트
          </button>
          <button type="button" className="btn-ghost" onClick={onClose} disabled={saving}>
            취소
          </button>
          <button type="button" className="btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {isEdit ? '수정' : '저장'}
          </button>
        </div>
      </div>
    </div>
  );
}
