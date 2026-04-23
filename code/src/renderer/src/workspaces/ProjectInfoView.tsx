import { useEffect, useState } from 'react';
import { Save, Plus, Trash2, Database, Pencil, FileText } from 'lucide-react';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import { useConnectionStore, selectConnections } from '@renderer/stores/connectionStore';
import { useLogSourceStore, selectLogSources } from '@renderer/stores/logSourceStore';
import ConnectionFormModal from '@renderer/components/ConnectionFormModal';
import LogSourceFormModal from '@renderer/components/LogSourceFormModal';
import type { DbConnection, LogSource } from '@shared/types';

/**
 * 중앙 "정보" 탭의 컨텐츠: 프로젝트 메타데이터 편집.
 * (03-UI_설계.md §4.1)
 */
export default function ProjectInfoView(): JSX.Element {
  const active = useProjectStore(selectActiveProject);
  const update = useProjectStore((s) => s.update);
  const connections = useConnectionStore(selectConnections(active?.id ?? null));
  const loadConnections = useConnectionStore((s) => s.load);
  const removeConnection = useConnectionStore((s) => s.remove);
  const logSources = useLogSourceStore(selectLogSources(active?.id ?? null));
  const loadLogSources = useLogSourceStore((s) => s.load);
  const removeLogSource = useLogSourceStore((s) => s.remove);

  const [form, setForm] = useState({
    name: '',
    description: '',
    codePathFrontend: '',
    codePathBackend: '',
    defaultWebUrl: ''
  });
  const [saved, setSaved] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DbConnection | null>(null);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<LogSource | null>(null);

  useEffect(() => {
    if (active) {
      setForm({
        name: active.name,
        description: active.description ?? '',
        codePathFrontend: active.codePathFrontend ?? '',
        codePathBackend: active.codePathBackend ?? '',
        defaultWebUrl: active.defaultWebUrl ?? ''
      });
      loadConnections(active.id);
      loadLogSources(active.id);
    }
  }, [active, loadConnections, loadLogSources]);

  if (!active) {
    return (
      <div className="panel-empty">
        왼쪽에서 프로젝트를 선택하거나 새로 만드세요.
      </div>
    );
  }

  const handleSave = async (): Promise<void> => {
    await update(active.id, {
      name: form.name.trim() || active.name,
      description: form.description.trim() || null,
      codePathFrontend: form.codePathFrontend.trim() || null,
      codePathBackend: form.codePathBackend.trim() || null,
      defaultWebUrl: form.defaultWebUrl.trim() || null
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="max-w-3xl space-y-6">
      <h2 className="text-xl font-semibold text-app-text-primary">프로젝트 정보</h2>

      <Field label="프로젝트 이름">
        <input
          type="text"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className="input-field"
        />
      </Field>

      <Field label="설명">
        <textarea
          rows={3}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          className="input-textarea"
          placeholder="이 프로젝트가 어떤 성격인지 자유롭게 기록하세요. Claude에게 맥락을 제공합니다."
        />
      </Field>

      <div className="form-section">
        <h3 className="form-section-title">코드 경로</h3>

        <div className="space-y-3">
          <Field label="프론트엔드">
            <input
              type="text"
              value={form.codePathFrontend}
              onChange={(e) => setForm({ ...form, codePathFrontend: e.target.value })}
              placeholder="D:\\projects\\my-app\\frontend"
              className="input-field-mono"
            />
          </Field>
          <Field label="백엔드">
            <input
              type="text"
              value={form.codePathBackend}
              onChange={(e) => setForm({ ...form, codePathBackend: e.target.value })}
              placeholder="D:\\projects\\my-app\\backend"
              className="input-field-mono"
            />
          </Field>
          <Field label="기본 웹 URL">
            <input
              type="text"
              value={form.defaultWebUrl}
              onChange={(e) => setForm({ ...form, defaultWebUrl: e.target.value })}
              placeholder="http://localhost:3000"
              className="input-field-mono"
            />
          </Field>
        </div>
      </div>

      <div className="form-section">
        <div className="flex items-center justify-between mb-3">
          <h3 className="form-section-title mb-0">DB 연결</h3>
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => setModalOpen(true)}
          >
            <Plus size={14} />
            연결 추가
          </button>
        </div>

        {connections.length === 0 ? (
          <p className="input-help">등록된 DB 연결이 없습니다. 우측 상단에서 추가하세요.</p>
        ) : (
          <ul className="space-y-2">
            {connections.map((c) => (
              <li
                key={c.id}
                className="flex items-center gap-3 p-2.5 bg-app-bg-tertiary border border-white/5 rounded-md"
              >
                <Database size={16} className="text-app-accent flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-app-text-primary truncate">
                    {c.alias}
                  </div>
                  <div className="text-xs text-app-text-muted font-mono truncate">
                    {c.dbType}://{c.username}@{c.host}:{c.port}/{c.databaseName}
                  </div>
                </div>
                <span className={c.environment === 'prod' ? 'badge-danger' : 'badge-muted'}>
                  {c.environment}
                </span>
                <span className={c.accessMode === 'readonly' ? 'badge-success' : 'badge-warning'}>
                  {c.accessMode === 'readonly' ? 'RO' : 'RW'}
                </span>
                <button
                  type="button"
                  className="p-1 rounded text-app-text-muted hover:text-app-accent hover:bg-app-accent/10 transition-colors"
                  title="수정"
                  onClick={() => setEditing(c)}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="p-1 rounded text-app-text-muted hover:text-app-danger hover:bg-app-danger/10 transition-colors"
                  title="삭제"
                  onClick={() => {
                    if (confirm(`"${c.alias}" 연결을 삭제하시겠습니까?`)) {
                      removeConnection(active.id, c.id);
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 로그 연결 (Phase 25-A/B) */}
      <div className="form-section">
        <div className="flex items-center justify-between mb-3">
          <h3 className="form-section-title mb-0">로그 연결</h3>
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => setLogModalOpen(true)}
          >
            <Plus size={14} />
            연결 추가
          </button>
        </div>

        {logSources.length === 0 ? (
          <p className="input-help">
            등록된 로그 연결이 없습니다. 운영 로그를 본 앱과 Claude가 분석할 수 있게 추가하세요.
          </p>
        ) : (
          <ul className="space-y-2">
            {logSources.map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-3 p-2.5 bg-app-bg-tertiary border border-white/5 rounded-md"
              >
                <FileText size={16} className="text-app-accent flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-app-text-primary truncate">
                    {s.alias}
                  </div>
                  <div
                    className="text-xs text-app-text-muted font-mono truncate"
                    title={s.folderPath ?? s.remoteFolderPath ?? ''}
                  >
                    {s.sourceType === 'local_file' ? '📁 ' : '🔗 '}
                    {s.folderPath ?? s.remoteFolderPath ?? s.sourceType}
                    {s.filePattern && (
                      <span className="ml-1.5 text-app-text-muted">
                        · 패턴 {s.filePattern}
                      </span>
                    )}
                  </div>
                </div>
                <span className="badge-muted">{s.encoding}</span>
                <button
                  type="button"
                  className="p-1 rounded text-app-text-muted hover:text-app-accent hover:bg-app-accent/10 transition-colors"
                  title="수정"
                  onClick={() => setEditingLog(s)}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="p-1 rounded text-app-text-muted hover:text-app-danger hover:bg-app-danger/10 transition-colors"
                  title="삭제"
                  onClick={() => {
                    if (confirm(`"${s.alias}" 로그 연결을 삭제하시겠습니까?`)) {
                      removeLogSource(active.id, s.id);
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-3 pt-2">
        <button
          type="button"
          onClick={handleSave}
          className="btn-primary"
        >
          <Save size={14} />
          저장
        </button>
        {saved && <span className="text-sm text-app-success">✓ 저장되었습니다.</span>}
      </div>

      {modalOpen && (
        <ConnectionFormModal
          projectId={active.id}
          onClose={() => setModalOpen(false)}
        />
      )}

      {editing && (
        <ConnectionFormModal
          projectId={active.id}
          existing={editing}
          onClose={() => setEditing(null)}
        />
      )}

      {logModalOpen && (
        <LogSourceFormModal
          projectId={active.id}
          onClose={() => setLogModalOpen(false)}
        />
      )}

      {editingLog && (
        <LogSourceFormModal
          projectId={active.id}
          existing={editingLog}
          onClose={() => setEditingLog(null)}
        />
      )}
    </div>
  );
}

function Field({
  label,
  children
}: {
  label: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <label className="block">
      <span className="input-label">{label}</span>
      {children}
    </label>
  );
}
