import { useState } from 'react';
import {
  X,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  FileSearch,
  Plug,
  FileText
} from 'lucide-react';
import { useLogSourceStore } from '@renderer/stores/logSourceStore';
import { useFocusOnMount } from '@renderer/hooks/useFocusOnMount';
import type {
  LogSource,
  LogSourceType,
  LogTestResult,
  SshAuthMethod
} from '@shared/types';

interface Props {
  projectId: string;
  onClose: () => void;
  onSaved?: () => void;
  /** 수정 모드 — 기존 연결 정보를 받아 편집 */
  existing?: LogSource;
}

interface FormState {
  alias: string;
  sourceType: LogSourceType;
  // local_file (폴더 모델)
  folderPath: string;
  // 공통
  filePattern: string;
  encoding: string;
  description: string;
  // ssh_tail
  sshHost: string;
  sshPort: string;
  sshUser: string;
  sshAuthMethod: SshAuthMethod;
  sshKeyPath: string;
  sshPassword: string; // input only — keytar에 저장
  remoteFolderPath: string;
}

interface SourceTypeOption {
  value: LogSourceType;
  label: string;
  enabled: boolean;
}

const SOURCE_TYPES: SourceTypeOption[] = [
  { value: 'local_file', label: '📁 로컬 폴더', enabled: true },
  { value: 'ssh_tail', label: '🌐 SSH 원격 폴더', enabled: true },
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
  folderPath: '',
  filePattern: '*.log',
  encoding: 'utf-8',
  description: '',
  sshHost: '',
  sshPort: '22',
  sshUser: '',
  sshAuthMethod: 'password',
  sshKeyPath: '',
  sshPassword: '',
  remoteFolderPath: ''
});

const formFromExisting = (s: LogSource): FormState => ({
  alias: s.alias,
  sourceType: s.sourceType,
  folderPath: s.folderPath ?? '',
  filePattern: s.filePattern ?? '',
  encoding: s.encoding,
  description: s.description ?? '',
  sshHost: s.sshHost ?? '',
  sshPort: String(s.sshPort ?? 22),
  sshUser: s.sshUser ?? '',
  sshAuthMethod: s.sshAuthMethod ?? 'password',
  sshKeyPath: s.sshKeyPath ?? '',
  sshPassword: '', // 보안상 표시 안 함 — 비워두면 keytar에 저장된 거 그대로
  remoteFolderPath: s.remoteFolderPath ?? ''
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
  const testSsh = useLogSourceStore((s) => s.testSsh);
  const aliasInputRef = useFocusOnMount<HTMLInputElement>();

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
    if (form.sourceType === 'local_file') {
      if (!form.folderPath.trim()) return '폴더 경로를 입력하세요.';
      if (!/^([a-zA-Z]:[\\/]|[\\/]{2}|\/)/.test(form.folderPath)) {
        return '절대 경로만 허용됩니다 (예: D:\\tomcat\\logs).';
      }
    } else if (form.sourceType === 'ssh_tail') {
      if (!form.sshHost.trim()) return 'SSH 호스트를 입력하세요.';
      const port = Number(form.sshPort);
      if (!Number.isInteger(port) || port <= 0 || port > 65535) {
        return '포트가 올바르지 않습니다 (1~65535).';
      }
      if (!form.sshUser.trim()) return 'SSH 사용자를 입력하세요.';
      if (form.sshAuthMethod === 'password') {
        if (!isEdit && !form.sshPassword) return '비밀번호를 입력하세요.';
      } else {
        if (!form.sshKeyPath.trim()) return '키 파일 경로를 입력하세요.';
      }
      if (!form.remoteFolderPath.trim()) return '원격 폴더 경로를 입력하세요.';
    } else {
      return '이 연결 타입은 아직 지원되지 않습니다.';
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
      let r: LogTestResult;
      if (form.sourceType === 'local_file') {
        r = await test(form.folderPath.trim(), form.filePattern.trim(), form.encoding || 'utf-8');
      } else {
        r = await testSsh({
          host: form.sshHost.trim(),
          port: Number(form.sshPort),
          username: form.sshUser.trim(),
          password: form.sshPassword || undefined,
          privateKeyPath: form.sshKeyPath.trim() || undefined,
          authMethod: form.sshAuthMethod,
          remoteFolder: form.remoteFolderPath.trim(),
          filePattern: form.filePattern.trim(),
          existingId: existing?.id
        });
      }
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
      const payload = {
        projectId,
        alias: form.alias.trim(),
        sourceType: form.sourceType,
        folderPath: form.sourceType === 'local_file' ? form.folderPath.trim() : null,
        remoteFolderPath:
          form.sourceType === 'ssh_tail' ? form.remoteFolderPath.trim() : null,
        filePattern: form.filePattern.trim(),
        // deprecated 옛 컬럼 — 항상 null
        filePath: null,
        remoteFilePath: null,
        encoding: form.encoding,
        description: form.description.trim() || null,
        sshHost: form.sourceType === 'ssh_tail' ? form.sshHost.trim() : null,
        sshPort: form.sourceType === 'ssh_tail' ? Number(form.sshPort) : null,
        sshUser: form.sourceType === 'ssh_tail' ? form.sshUser.trim() : null,
        sshAuthMethod: form.sourceType === 'ssh_tail' ? form.sshAuthMethod : null,
        sshKeyPath:
          form.sourceType === 'ssh_tail' && form.sshAuthMethod === 'key'
            ? form.sshKeyPath.trim()
            : null,
        sshPassword: form.sshPassword || undefined
      };
      if (isEdit && existing) {
        await update(projectId, existing.id, payload);
      } else {
        await create(payload);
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

  const formatRelativeTime = (mtimeMs: number): string => {
    const diff = Date.now() - mtimeMs;
    if (diff < 60_000) return '방금';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}분 전`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}시간 전`;
    return `${Math.floor(diff / 86_400_000)}일 전`;
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title flex items-center gap-2">
            <Plug size={16} />
            {isEdit ? '로그 연결 수정' : '로그 연결 추가'}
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
              ref={aliasInputRef}
              type="text"
              value={form.alias}
              onChange={(e) => setField('alias', e.target.value)}
              placeholder="예: 운영 톰캣 / 로컬 dev 로그 등"
              className="input-field"
            />
          </label>

          {/* 연결 타입 */}
          <label className="block">
            <span className="input-label">연결 타입</span>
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
            <span className="input-help">
              연결 1개 = 폴더 1개. 폴더 안 여러 파일을 한 곳에서 본다 (DB 연결 = DB 인스턴스 1개,
              안에 여러 테이블 있는 것과 같음).
            </span>
          </label>

          {/* local_file 전용 — 폴더 경로 */}
          {form.sourceType === 'local_file' && (
            <label className="block">
              <span className="input-label">폴더 경로 (절대 경로)</span>
              <input
                type="text"
                value={form.folderPath}
                onChange={(e) => setField('folderPath', e.target.value)}
                placeholder="D:\tomcat\logs"
                className="input-field-mono"
                autoComplete="off"
                spellCheck={false}
              />
              <span className="input-help">
                서브폴더는 포함하지 않음. 폴더 안의 파일만 본다 (1단계).
              </span>
            </label>
          )}

          {/* ssh_tail 전용 필드 */}
          {form.sourceType === 'ssh_tail' && (
            <>
              <div className="grid grid-cols-[1fr_120px] gap-2">
                <label className="block">
                  <span className="input-label">호스트</span>
                  <input
                    type="text"
                    value={form.sshHost}
                    onChange={(e) => setField('sshHost', e.target.value)}
                    placeholder="prod-was-01.example.com"
                    className="input-field-mono"
                    autoComplete="off"
                  />
                </label>
                <label className="block">
                  <span className="input-label">포트</span>
                  <input
                    type="number"
                    value={form.sshPort}
                    onChange={(e) => setField('sshPort', e.target.value)}
                    className="input-field-mono"
                  />
                </label>
              </div>

              <label className="block">
                <span className="input-label">SSH 사용자</span>
                <input
                  type="text"
                  value={form.sshUser}
                  onChange={(e) => setField('sshUser', e.target.value)}
                  placeholder="root, deploy 등"
                  className="input-field-mono"
                  autoComplete="off"
                />
              </label>

              <label className="block">
                <span className="input-label">인증 방식</span>
                <select
                  value={form.sshAuthMethod}
                  onChange={(e) => setField('sshAuthMethod', e.target.value as SshAuthMethod)}
                  className="input-field"
                >
                  <option value="password">비밀번호</option>
                  <option value="key">개인키 파일</option>
                </select>
              </label>

              {form.sshAuthMethod === 'password' && (
                <label className="block">
                  <span className="input-label">
                    비밀번호 {isEdit && '(비우면 기존 값 유지)'}
                  </span>
                  <input
                    type="password"
                    value={form.sshPassword}
                    onChange={(e) => setField('sshPassword', e.target.value)}
                    placeholder={isEdit ? '••••••• (변경 시에만 입력)' : ''}
                    className="input-field-mono"
                    autoComplete="off"
                  />
                </label>
              )}

              {form.sshAuthMethod === 'key' && (
                <>
                  <label className="block">
                    <span className="input-label">개인키 파일 경로 (절대 경로)</span>
                    <input
                      type="text"
                      value={form.sshKeyPath}
                      onChange={(e) => setField('sshKeyPath', e.target.value)}
                      placeholder="C:\Users\me\.ssh\id_rsa"
                      className="input-field-mono"
                      autoComplete="off"
                    />
                  </label>
                  <label className="block">
                    <span className="input-label">
                      passphrase (키에 암호 없으면 비워두기{isEdit && ', 비우면 기존 값 유지'})
                    </span>
                    <input
                      type="password"
                      value={form.sshPassword}
                      onChange={(e) => setField('sshPassword', e.target.value)}
                      className="input-field-mono"
                      autoComplete="off"
                    />
                  </label>
                </>
              )}

              <label className="block">
                <span className="input-label">원격 폴더 경로 (절대 경로)</span>
                <input
                  type="text"
                  value={form.remoteFolderPath}
                  onChange={(e) => setField('remoteFolderPath', e.target.value)}
                  placeholder="/opt/tomcat/logs"
                  className="input-field-mono"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
            </>
          )}

          {/* 파일 패턴 (공통) */}
          <label className="block">
            <span className="input-label">
              포함할 파일 패턴 <span className="text-app-text-muted">(콤마로 여러 개)</span>
            </span>
            <input
              type="text"
              value={form.filePattern}
              onChange={(e) => setField('filePattern', e.target.value)}
              placeholder="*.log,*.txt,catalina.*"
              className="input-field-mono"
              autoComplete="off"
              spellCheck={false}
            />
            <span className="input-help">
              빈 칸 = 모든 파일. 노이즈 제외용 (예: <code>*.log,catalina.*</code>). <code>*</code>{' '}
              <code>?</code> 만 지원.
            </span>
          </label>

          {/* 인코딩 (공통) */}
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

          {/* 설명 (공통) */}
          <label className="block">
            <span className="input-label">설명 (선택)</span>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              placeholder="예: 운영 서버 톰캣 로그"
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

          {/* 테스트 결과 — 폴더 모델 */}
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
                    폴더 정상 — 매칭 파일 {testResult.files?.length ?? 0}개
                  </div>

                  {testResult.files && testResult.files.length > 0 && (
                    <div>
                      <div className="text-[10px] uppercase text-app-text-muted tracking-wider mt-1">
                        폴더 안 파일 (mtime 내림차순, 상위 10개)
                      </div>
                      <div className="bg-app-bg-secondary border border-white/10 rounded p-2 max-h-40 overflow-auto space-y-1">
                        {testResult.files.slice(0, 10).map((f) => (
                          <div
                            key={f.name}
                            className="flex items-center gap-2 text-[11px] font-mono"
                          >
                            <FileText size={10} className="text-app-text-muted flex-shrink-0" />
                            <span className="text-app-text-primary truncate flex-1">{f.name}</span>
                            <span className="text-app-text-muted">
                              {formatRelativeTime(f.mtimeMs)}
                            </span>
                            <span className="text-app-text-muted">{formatFileSize(f.size)}</span>
                          </div>
                        ))}
                        {testResult.files.length > 10 && (
                          <div className="text-[10px] text-app-text-muted">
                            … 외 {testResult.files.length - 10}개
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {testResult.files && testResult.files.length === 0 && (
                    <div className="text-[11px] text-app-warning">
                      ⚠ 패턴과 일치하는 파일이 없습니다. 폴더 경로 또는 파일 패턴을 확인하세요.
                    </div>
                  )}

                  {testResult.preview && testResult.preview.length > 0 && (
                    <div>
                      <div className="text-[10px] uppercase text-app-text-muted tracking-wider mt-1">
                        가장 최근 파일{' '}
                        {testResult.previewFile && (
                          <span className="normal-case font-mono">({testResult.previewFile})</span>
                        )}{' '}
                        의 마지막 5줄
                      </div>
                      <pre className="font-mono text-[11px] bg-app-bg-secondary border border-white/10 rounded p-2 max-h-32 overflow-auto whitespace-pre-wrap break-all text-app-text-primary">
                        {testResult.preview.join('\n')}
                      </pre>
                    </div>
                  )}

                  {testResult.detected && testResult.preview && testResult.preview.length > 0 && (
                    <div className="text-[11px] space-y-0.5">
                      <div className="text-[10px] uppercase text-app-text-muted tracking-wider mt-1">
                        🔍 자동 감지 (가장 최근 파일 기준)
                      </div>
                      <div
                        className={
                          testResult.detected.timestampPattern
                            ? 'text-app-success'
                            : 'text-app-warning'
                        }
                      >
                        {testResult.detected.timestampPattern
                          ? `✅ 타임스탬프: ${testResult.detected.timestampPattern}`
                          : '⚠ 타임스탬프 패턴 미감지'}
                      </div>
                      <div
                        className={
                          testResult.detected.levelPattern
                            ? 'text-app-success'
                            : 'text-app-warning'
                        }
                      >
                        {testResult.detected.levelPattern
                          ? `✅ 레벨: ${testResult.detected.levelPattern}`
                          : '⚠ 레벨 패턴 미감지'}
                      </div>
                      <div
                        className={
                          testResult.detected.multilineDetected
                            ? 'text-app-success'
                            : 'text-app-text-muted'
                        }
                      >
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
            disabled={testing}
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
