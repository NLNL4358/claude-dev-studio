import { useState } from 'react';
import { X, Plug, Save, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { useConnectionStore } from '@renderer/stores/connectionStore';
import { useFocusOnMount } from '@renderer/hooks/useFocusOnMount';
import type { DbConnection, DbType, DbEnvironment, DbAccessMode } from '@shared/types';

interface Props {
  projectId: string;
  onClose: () => void;
  onSaved?: () => void;
  /** 수정 모드 — 기존 연결 정보를 받아 편집 */
  existing?: DbConnection;
}

interface FormState {
  alias: string;
  dbType: DbType;
  host: string;
  port: string;
  username: string;
  password: string;
  databaseName: string;
  environment: DbEnvironment;
  accessMode: DbAccessMode;
}

const DEFAULT_PORT: Record<DbType, number> = {
  mysql: 3306,
  mariadb: 3306,
  postgresql: 5432,
  oracle: 1521
};

const initialForm = (): FormState => ({
  alias: '',
  dbType: 'mysql',
  host: 'localhost',
  port: '3306',
  username: '',
  password: '',
  databaseName: '',
  environment: 'dev',
  accessMode: 'readonly'
});

const formFromExisting = (c: DbConnection): FormState => ({
  alias: c.alias,
  dbType: c.dbType,
  host: c.host,
  port: String(c.port),
  username: c.username,
  password: '', // 보안상 기존 비밀번호는 표시하지 않음
  databaseName: c.databaseName,
  environment: c.environment,
  accessMode: c.accessMode
});

export default function ConnectionFormModal({
  projectId,
  onClose,
  onSaved,
  existing
}: Props): JSX.Element {
  const create = useConnectionStore((s) => s.create);
  const update = useConnectionStore((s) => s.update);
  const test = useConnectionStore((s) => s.test);
  const aliasInputRef = useFocusOnMount<HTMLInputElement>();

  const isEdit = !!existing;
  const [form, setForm] = useState<FormState>(() =>
    existing ? formFromExisting(existing) : initialForm()
  );
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    msg: string;
    latencyMs?: number;
    serverVersion?: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setTestResult(null);
    setFormError(null);
  };

  const handleDbTypeChange = (dbType: DbType): void => {
    setForm((prev) => ({
      ...prev,
      dbType,
      port: String(DEFAULT_PORT[dbType])
    }));
    setTestResult(null);
  };

  const validate = (): string | null => {
    if (!form.alias.trim()) return '별칭을 입력하세요.';
    if (!form.host.trim()) return '호스트를 입력하세요.';
    const portNum = Number(form.port);
    if (!Number.isInteger(portNum) || portNum <= 0 || portNum > 65535)
      return '포트는 1~65535 범위의 정수여야 합니다.';
    if (!form.username.trim()) return '사용자명을 입력하세요.';
    if (!form.databaseName.trim()) return '데이터베이스명을 입력하세요.';
    // 신규 등록 시에만 비밀번호 필수, 수정 시에는 빈 칸이면 기존 유지
    if (!isEdit && !form.password) return '비밀번호를 입력하세요.';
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
      const result = await test({
        dbType: form.dbType,
        host: form.host.trim(),
        port: Number(form.port),
        username: form.username.trim(),
        password: form.password,
        databaseName: form.databaseName.trim(),
        ...(isEdit && existing ? { existingId: existing.id } : {})
      });
      if (result.ok) {
        setTestResult({
          ok: true,
          msg: `연결 성공 (${result.latencyMs}ms)`,
          latencyMs: result.latencyMs,
          serverVersion: result.serverVersion
        });
      } else {
        setTestResult({ ok: false, msg: result.error ?? '연결 실패' });
      }
    } catch (e) {
      setTestResult({ ok: false, msg: (e as Error).message });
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
          dbType: form.dbType,
          host: form.host.trim(),
          port: Number(form.port),
          username: form.username.trim(),
          databaseName: form.databaseName.trim(),
          environment: form.environment,
          accessMode: form.accessMode,
          ...(form.password ? { password: form.password } : {})
        });
      } else {
        await create({
          projectId,
          alias: form.alias.trim(),
          dbType: form.dbType,
          host: form.host.trim(),
          port: Number(form.port),
          username: form.username.trim(),
          password: form.password,
          databaseName: form.databaseName.trim(),
          environment: form.environment,
          accessMode: form.accessMode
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

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">{isEdit ? 'DB 연결 수정' : 'DB 연결 추가'}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <Field label="별칭" required hint="이 연결을 부를 이름. 예: 내 개발 DB">
            <input
              ref={aliasInputRef}
              type="text"
              value={form.alias}
              onChange={(e) => setField('alias', e.target.value)}
              placeholder="예: 개발 DB"
              className="input-field"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="DB 종류" required hint="드라이버">
              <select
                value={form.dbType}
                onChange={(e) => handleDbTypeChange(e.target.value as DbType)}
                className="select-field"
              >
                <option value="mysql">MySQL</option>
                <option value="mariadb">MariaDB</option>
                <option value="postgresql">PostgreSQL</option>
                <option value="oracle" disabled>
                  Oracle (v0.2 예정)
                </option>
              </select>
            </Field>
            <Field label="환경">
              <select
                value={form.environment}
                onChange={(e) => setField('environment', e.target.value as DbEnvironment)}
                className="select-field"
              >
                <option value="dev">dev (개발용)</option>
                <option value="stage">stage (검증용)</option>
                <option value="prod">prod (실서비스)</option>
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-[1fr_180px] gap-3">
            <Field label="호스트" required hint="서버 주소">
              <input
                type="text"
                value={form.host}
                onChange={(e) => setField('host', e.target.value)}
                placeholder="예: localhost 또는 db.example.com"
                className="input-field-mono"
              />
            </Field>
            <Field label="포트" required hint="MySQL 기본 3306">
              <input
                type="number"
                value={form.port}
                onChange={(e) => setField('port', e.target.value)}
                className="input-field-mono"
              />
            </Field>
          </div>

          <Field label="데이터베이스" required hint="접속할 DB(스키마) 이름">
            <input
              type="text"
              value={form.databaseName}
              onChange={(e) => setField('databaseName', e.target.value)}
              placeholder="예: mydb"
              className="input-field-mono"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="사용자명" required hint="DB 계정">
              <input
                type="text"
                value={form.username}
                onChange={(e) => setField('username', e.target.value)}
                className="input-field-mono"
                autoComplete="off"
              />
            </Field>
            <Field
              label="비밀번호"
              hint={isEdit ? '비워두면 변경 안 함' : 'DB 계정의 비밀번호'}
            >
              <input
                type="password"
                value={form.password}
                onChange={(e) => setField('password', e.target.value)}
                placeholder={isEdit ? '변경하지 않으려면 비워두세요' : ''}
                className="input-field-mono"
                autoComplete="new-password"
              />
            </Field>
          </div>

          <Field label="접근 모드" hint="Claude가 이 DB에 무엇을 할 수 있는지">
            <div className="flex gap-3 text-sm">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="accessMode"
                  value="readonly"
                  checked={form.accessMode === 'readonly'}
                  onChange={() => setField('accessMode', 'readonly')}
                />
                <span>읽기 전용 (조회만, 권장)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="accessMode"
                  value="readwrite"
                  checked={form.accessMode === 'readwrite'}
                  onChange={() => setField('accessMode', 'readwrite')}
                />
                <span>읽기/쓰기 (수정 가능)</span>
              </label>
            </div>
          </Field>

          {testResult && (
            <div
              className={
                testResult.ok
                  ? 'flex items-start gap-2 text-sm text-app-success'
                  : 'flex items-start gap-2 text-sm text-app-danger'
              }
            >
              {testResult.ok ? (
                <CheckCircle2 size={16} className="mt-0.5 flex-shrink-0" />
              ) : (
                <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
              )}
              <div>
                <div>{testResult.msg}</div>
                {testResult.serverVersion && (
                  <div className="text-xs text-app-text-muted mt-0.5">
                    서버 버전: {testResult.serverVersion}
                  </div>
                )}
              </div>
            </div>
          )}

          {formError && (
            <div className="flex items-start gap-2 text-sm text-app-danger">
              <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
              <span>{formError}</span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-secondary"
            onClick={handleTest}
            disabled={testing || saving}
          >
            {testing ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Plug size={14} />
            )}
            연결 테스트
          </button>
          <div className="flex-1" />
          <button type="button" className="btn-ghost" onClick={onClose} disabled={saving}>
            취소
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleSave}
            disabled={saving || testing}
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            저장
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  required,
  hint,
  children
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <label className="block">
      <span className="input-label">
        {label}
        {required && <span className="text-app-danger ml-0.5">*</span>}
        {hint && <span className="text-app-text-muted ml-1 font-normal">({hint})</span>}
      </span>
      {children}
    </label>
  );
}
