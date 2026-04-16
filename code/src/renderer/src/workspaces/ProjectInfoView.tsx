import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';

/**
 * 중앙 "정보" 탭의 컨텐츠: 프로젝트 메타데이터 편집.
 * (03-UI_설계.md §4.1)
 */
export default function ProjectInfoView(): JSX.Element {
  const active = useProjectStore(selectActiveProject);
  const update = useProjectStore((s) => s.update);

  const [form, setForm] = useState({
    name: '',
    description: '',
    codePathFrontend: '',
    codePathBackend: '',
    defaultWebUrl: ''
  });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (active) {
      setForm({
        name: active.name,
        description: active.description ?? '',
        codePathFrontend: active.codePathFrontend ?? '',
        codePathBackend: active.codePathBackend ?? '',
        defaultWebUrl: active.defaultWebUrl ?? ''
      });
    }
  }, [active]);

  if (!active) {
    return (
      <div className="text-app-text-muted text-sm">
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
          className="w-full bg-app-bg-tertiary border border-white/5 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-app-accent/50"
        />
      </Field>

      <Field label="설명">
        <textarea
          rows={3}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          className="w-full bg-app-bg-tertiary border border-white/5 rounded-md px-3 py-2 text-sm resize-y focus:outline-none focus:border-app-accent/50"
          placeholder="이 프로젝트가 어떤 성격인지 자유롭게 기록하세요. Claude에게 맥락을 제공합니다."
        />
      </Field>

      <div className="border-t border-white/5 pt-4">
        <h3 className="text-sm font-semibold text-app-text-primary/80 mb-3">코드 경로</h3>

        <div className="space-y-3">
          <Field label="프론트엔드">
            <input
              type="text"
              value={form.codePathFrontend}
              onChange={(e) => setForm({ ...form, codePathFrontend: e.target.value })}
              placeholder="D:\\projects\\my-app\\frontend"
              className="w-full bg-app-bg-tertiary border border-white/5 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-app-accent/50 font-mono"
            />
          </Field>
          <Field label="백엔드">
            <input
              type="text"
              value={form.codePathBackend}
              onChange={(e) => setForm({ ...form, codePathBackend: e.target.value })}
              placeholder="D:\\projects\\my-app\\backend"
              className="w-full bg-app-bg-tertiary border border-white/5 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-app-accent/50 font-mono"
            />
          </Field>
          <Field label="기본 웹 URL">
            <input
              type="text"
              value={form.defaultWebUrl}
              onChange={(e) => setForm({ ...form, defaultWebUrl: e.target.value })}
              placeholder="http://localhost:3000"
              className="w-full bg-app-bg-tertiary border border-white/5 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-app-accent/50 font-mono"
            />
          </Field>
        </div>
      </div>

      <div className="border-t border-white/5 pt-4">
        <h3 className="text-sm font-semibold text-app-text-primary/80 mb-3">DB 연결</h3>
        <p className="text-xs text-app-text-muted">Phase 7에서 구현됩니다.</p>
      </div>

      <div className="flex items-center gap-3 pt-2">
        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-2 bg-app-accent hover:bg-app-accent/90 text-white rounded-md px-4 py-2 text-sm font-medium transition-colors"
        >
          <Save size={14} />
          저장
        </button>
        {saved && <span className="text-sm text-app-success">✓ 저장되었습니다.</span>}
      </div>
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
      <span className="block text-xs text-app-text-muted mb-1.5">{label}</span>
      {children}
    </label>
  );
}
