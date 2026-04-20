import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  RefreshCw,
  GitBranch,
  AlertTriangle,
  FolderOpen,
  Folder,
  FileText,
  ChevronRight,
  ChevronDown,
  Eye,
  GitCompare
} from 'lucide-react';
import { Editor } from '@monaco-editor/react';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import DiffEditor, { guessLanguage } from '@renderer/components/DiffEditor';
import { cn } from '@renderer/lib/utils';
import type { GitChangedFile, GitFileDiff, GitFileStatus, GitRepoInfo } from '@shared/types';

/**
 * 변경사항 뷰 (FR-11) — 옵션 B 통합 모드
 *
 * 좌측: 활성 프로젝트의 전체 파일 트리 (변경된 파일은 색상 강조)
 * 우측: 변경 있으면 DiffEditor, 없으면 read-only Editor
 * 상단: 시점 드롭다운, [전체/변경] 필터, 새로고침, 브랜치
 *
 * read-only — 편집은 외부 IDE (ADR-0006). 롤백은 Phase 20.
 */

type ScopeKind = 'working' | 'commits' | 'sha';

interface Scope {
  kind: ScopeKind;
  value?: string;
}

interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'dir';
  status?: GitFileStatus;
  children?: FileNode[];
}

const STATUS_COLOR: Record<GitFileStatus, string> = {
  M: 'text-app-warning',
  A: 'text-app-success',
  D: 'text-app-danger',
  R: 'text-cyan-400',
  '??': 'text-app-text-muted'
};

const STATUS_BADGE: Record<GitFileStatus, string> = {
  M: 'M',
  A: 'A',
  D: 'D',
  R: 'R',
  '??': '?'
};

export default function CodeChangesView(): JSX.Element {
  const active = useProjectStore(selectActiveProject);

  const [repoInfo, setRepoInfo] = useState<GitRepoInfo | null>(null);
  const [scope, setScope] = useState<Scope>({ kind: 'working' });
  const [allFiles, setAllFiles] = useState<string[]>([]);
  const [changedFiles, setChangedFiles] = useState<GitChangedFile[]>([]);
  const [summary, setSummary] = useState<{ filesChanged: number; insertions: number; deletions: number }>({
    filesChanged: 0,
    insertions: 0,
    deletions: 0
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [filterChanged, setFilterChanged] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ref = useMemo<string | undefined>(() => scopeToRef(scope), [scope]);

  const statusMap = useMemo(() => {
    const m = new Map<string, GitFileStatus>();
    for (const f of changedFiles) m.set(f.path, f.status);
    return m;
  }, [changedFiles]);

  const tree = useMemo(() => buildTree(allFiles, statusMap), [allFiles, statusMap]);
  const visibleTree = useMemo(
    () => (filterChanged ? filterTreeByChanged(tree) : tree),
    [tree, filterChanged]
  );

  /** repo 정보 로드 (활성 프로젝트 변경 시) */
  useEffect(() => {
    if (!active) {
      setRepoInfo(null);
      return;
    }
    window.api.git.repoInfo(active.id).then(setRepoInfo).catch(() => setRepoInfo(null));
  }, [active?.id]);

  /** 전체 파일 + 변경 목록 + 요약 로드 */
  const refresh = useCallback(async () => {
    if (!active || !repoInfo?.isRepo) return;
    setLoading(true);
    setError(null);
    try {
      const [list, changed, sum] = await Promise.all([
        window.api.git.listAllFiles(active.id),
        window.api.git.diffStatus(active.id, ref),
        window.api.git.diffSummary(active.id, ref)
      ]);
      setAllFiles(list);
      setChangedFiles(changed);
      setSummary(sum);
      // 변경된 파일이 들어있는 폴더는 자동 펼침 (UX)
      const auto = new Set<string>();
      for (const f of changed) {
        const parts = f.path.split('/');
        let acc = '';
        for (let i = 0; i < parts.length - 1; i++) {
          acc = acc ? `${acc}/${parts[i]}` : parts[i];
          auto.add(acc);
        }
      }
      setExpanded((prev) => new Set([...prev, ...auto]));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [active?.id, repoInfo?.isRepo, ref]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const toggleFolder = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  // ── 빈 상태 / 안내 ──
  if (!active) {
    return <div className="panel-empty p-6">프로젝트를 선택하세요.</div>;
  }
  if (!repoInfo) {
    return <div className="panel-empty p-6">정보 확인 중...</div>;
  }
  if (!repoInfo.cwd) {
    return (
      <div className="p-6 max-w-xl space-y-3">
        <div className="flex items-center gap-2 text-app-warning">
          <AlertTriangle size={16} />
          <span className="font-medium">코드 경로가 설정되지 않았습니다.</span>
        </div>
        <p className="input-help">
          "정보" 탭에서 프론트엔드 또는 백엔드 코드 경로를 입력하세요. 변경사항 추적은 백엔드 경로를 우선합니다.
        </p>
      </div>
    );
  }
  if (!repoInfo.isRepo) {
    return (
      <div className="p-6 max-w-xl space-y-3">
        <div className="flex items-center gap-2 text-app-warning">
          <AlertTriangle size={16} />
          <span className="font-medium">git repository가 아닙니다.</span>
        </div>
        <p className="input-help">
          이 폴더는 git으로 초기화되지 않았습니다. 코드 변경 추적은 git을 사용하므로, 해당 폴더에서{' '}
          <code className="bg-app-bg-tertiary px-1 rounded">git init</code> 후 사용하세요.
        </p>
        <div className="text-xs text-app-text-muted font-mono break-all">{repoInfo.cwd}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* 상단 액션 바 */}
      <div className="px-4 py-2 bg-app-bg-secondary border-b border-white/5 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <ScopeSelector scope={scope} onChange={setScope} />
          <button
            type="button"
            onClick={() => setFilterChanged((v) => !v)}
            className={cn(
              'inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded border transition-colors',
              filterChanged
                ? 'bg-app-accent/15 border-app-accent/40 text-app-accent'
                : 'bg-app-bg-tertiary border-white/5 text-app-text-muted hover:text-app-text-primary'
            )}
            title={filterChanged ? '전체 파일 보기' : '변경된 파일만 보기'}
          >
            <GitCompare size={12} />
            {filterChanged ? '변경된 파일만' : '전체 파일'}
          </button>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="btn-secondary text-xs"
            title="새로고침"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            새로고침
          </button>
          <div className="flex-1" />
          <BranchBadge branch={repoInfo.branch} isProtected={repoInfo.isProtected} />
        </div>
        <div className="text-xs text-app-text-muted">
          {summary.filesChanged > 0 ? (
            <>
              {summary.filesChanged} 파일 변경 ·{' '}
              <span className="text-app-success">+{summary.insertions}</span> ·{' '}
              <span className="text-app-danger">-{summary.deletions}</span>
              <span className="text-app-text-muted"> · 전체 {allFiles.length} 파일</span>
            </>
          ) : (
            <>전체 {allFiles.length} 파일 · 변경사항 없음</>
          )}
        </div>
        {repoInfo.isProtected && (
          <div className="flex items-center gap-2 text-xs text-app-danger bg-app-danger/10 border border-app-danger/30 rounded px-2 py-1">
            <AlertTriangle size={12} />
            <span>운영 브랜치 ({repoInfo.branch})입니다. 롤백은 추가 확인이 필요합니다.</span>
          </div>
        )}
      </div>

      {/* 본문: 좌측 파일 트리 + 우측 viewer */}
      <div className="flex flex-1 overflow-hidden">
        {/* 좌측 파일 트리 */}
        <div className="w-72 border-r border-white/5 overflow-y-auto bg-app-bg-secondary">
          {error && (
            <div className="px-3 py-2 space-y-1">
              <div className="text-xs text-app-danger font-medium">조회 실패</div>
              <div className="text-[10px] text-app-text-muted whitespace-pre-wrap break-words">
                {error}
              </div>
            </div>
          )}
          {!error && visibleTree.length === 0 && !loading && (
            <div className="px-3 py-4 text-xs text-app-text-muted">
              {filterChanged ? '변경된 파일이 없습니다.' : '파일이 없습니다.'}
            </div>
          )}
          <div className="py-1">
            {visibleTree.map((node) => (
              <TreeItem
                key={node.path}
                node={node}
                depth={0}
                expanded={expanded}
                onToggle={toggleFolder}
                selected={selected}
                onSelect={setSelected}
              />
            ))}
          </div>
        </div>

        {/* 우측 viewer */}
        <div className="flex-1 flex flex-col overflow-hidden bg-app-bg-primary">
          {!selected ? (
            <div className="flex-1 flex items-center justify-center text-xs text-app-text-muted">
              <div className="text-center space-y-2">
                <FileText size={24} className="mx-auto opacity-40" />
                <div>왼쪽에서 파일을 선택하세요.</div>
              </div>
            </div>
          ) : (
            <FileViewer
              projectId={active.id}
              filePath={selected}
              status={statusMap.get(selected)}
              ref={ref}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ── 파일 viewer (변경 여부에 따라 분기) ──

function FileViewer({
  projectId,
  filePath,
  status,
  ref
}: {
  projectId: string;
  filePath: string;
  status?: GitFileStatus;
  ref?: string;
}): JSX.Element {
  const [diff, setDiff] = useState<GitFileDiff | null>(null);
  const [single, setSingle] = useState<{ content: string; binary: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setDiff(null);
    setSingle(null);

    if (status) {
      // 변경 있음 → diff
      window.api.git
        .diffFile(projectId, filePath, ref)
        .then(setDiff)
        .catch((err: Error) => setError(err.message))
        .finally(() => setLoading(false));
    } else {
      // 변경 없음 → read-only 단일 view
      window.api.git
        .readFile(projectId, filePath)
        .then(setSingle)
        .catch((err: Error) => setError(err.message))
        .finally(() => setLoading(false));
    }
  }, [projectId, filePath, status, ref]);

  return (
    <>
      <div className="px-4 py-2 border-b border-white/5 flex items-center gap-2 text-xs">
        {status ? (
          <GitCompare size={12} className={STATUS_COLOR[status]} />
        ) : (
          <Eye size={12} className="text-app-text-muted" />
        )}
        <span className="font-mono text-app-text-primary truncate" title={filePath}>
          {filePath}
        </span>
        {status && (
          <span className={cn('text-[10px] font-mono', STATUS_COLOR[status])}>[{status}]</span>
        )}
      </div>
      <div className="flex-1 overflow-hidden">
        {error ? (
          <div className="p-4 text-xs text-app-danger">로드 실패: {error}</div>
        ) : loading ? (
          <div className="flex items-center justify-center h-full text-xs text-app-text-muted">
            로드 중...
          </div>
        ) : status && diff ? (
          diff.binary ? (
            <div className="p-4 text-xs text-app-text-muted">
              바이너리 파일은 diff를 표시할 수 없습니다.
            </div>
          ) : (
            <DiffEditor
              original={diff.before}
              modified={diff.after}
              language={guessLanguage(filePath)}
            />
          )
        ) : !status && single ? (
          single.binary ? (
            <div className="p-4 text-xs text-app-text-muted">
              바이너리 파일은 표시할 수 없습니다.
            </div>
          ) : (
            <Editor
              height="100%"
              value={single.content}
              language={guessLanguage(filePath)}
              theme="vs-dark"
              options={{
                readOnly: true,
                minimap: { enabled: false },
                fontSize: 12,
                lineNumbers: 'on',
                scrollBeyondLastLine: false,
                automaticLayout: true,
                wordWrap: 'on'
              }}
              loading={
                <div className="flex items-center justify-center h-full text-app-text-muted text-xs">
                  에디터 로딩 중...
                </div>
              }
            />
          )
        ) : null}
      </div>
    </>
  );
}

// ── 폴더 트리 아이템 ──

function TreeItem({
  node,
  depth,
  expanded,
  onToggle,
  selected,
  onSelect
}: {
  node: FileNode;
  depth: number;
  expanded: Set<string>;
  onToggle: (path: string) => void;
  selected: string | null;
  onSelect: (path: string) => void;
}): JSX.Element {
  const isOpen = expanded.has(node.path);
  const isSelected = selected === node.path;
  const indent = { paddingLeft: `${8 + depth * 12}px` };

  if (node.type === 'dir') {
    return (
      <div>
        <button
          type="button"
          onClick={() => onToggle(node.path)}
          className="w-full text-left flex items-center gap-1 py-0.5 text-xs hover:bg-white/5 transition-colors"
          style={indent}
        >
          {isOpen ? (
            <ChevronDown size={10} className="text-app-text-muted flex-shrink-0" />
          ) : (
            <ChevronRight size={10} className="text-app-text-muted flex-shrink-0" />
          )}
          {isOpen ? (
            <FolderOpen size={12} className="text-app-text-muted flex-shrink-0" />
          ) : (
            <Folder size={12} className="text-app-text-muted flex-shrink-0" />
          )}
          <span className="text-app-text-primary/80 truncate">{node.name}</span>
        </button>
        {isOpen &&
          node.children?.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggle={onToggle}
              selected={selected}
              onSelect={onSelect}
            />
          ))}
      </div>
    );
  }

  // file
  return (
    <button
      type="button"
      onClick={() => onSelect(node.path)}
      className={cn(
        'w-full text-left flex items-center gap-1 py-0.5 text-xs hover:bg-white/5 transition-colors',
        isSelected && 'bg-app-accent/10'
      )}
      style={indent}
      title={node.path}
    >
      <span className="w-[10px] flex-shrink-0" />
      <FileText size={12} className="text-app-text-muted flex-shrink-0" />
      <span
        className={cn(
          'flex-1 min-w-0 truncate',
          isSelected ? 'text-app-accent' : 'text-app-text-primary/80'
        )}
      >
        {node.name}
      </span>
      {node.status && (
        <span className={cn('font-mono text-[10px] flex-shrink-0 mr-1', STATUS_COLOR[node.status])}>
          {STATUS_BADGE[node.status]}
        </span>
      )}
    </button>
  );
}

// ── 보조 컴포넌트 ──

function ScopeSelector({
  scope,
  onChange
}: {
  scope: Scope;
  onChange: (s: Scope) => void;
}): JSX.Element {
  const [shaInput, setShaInput] = useState('');
  const [commitsInput, setCommitsInput] = useState('5');

  return (
    <div className="flex items-center gap-2">
      <select
        value={scope.kind}
        onChange={(e) => {
          const kind = e.target.value as ScopeKind;
          if (kind === 'working') onChange({ kind });
          if (kind === 'commits') onChange({ kind, value: commitsInput });
          if (kind === 'sha') onChange({ kind, value: shaInput });
        }}
        className="bg-app-bg-tertiary text-xs border border-white/5 rounded px-2 py-1"
      >
        <option value="working">working tree (HEAD vs 현재)</option>
        <option value="commits">최근 N개 커밋</option>
        <option value="sha">특정 SHA</option>
      </select>

      {scope.kind === 'commits' && (
        <input
          type="number"
          min={1}
          value={commitsInput}
          onChange={(e) => {
            setCommitsInput(e.target.value);
            onChange({ kind: 'commits', value: e.target.value });
          }}
          className="bg-app-bg-tertiary text-xs border border-white/5 rounded px-2 py-1 w-16"
          placeholder="N"
        />
      )}
      {scope.kind === 'sha' && (
        <input
          type="text"
          value={shaInput}
          onChange={(e) => {
            setShaInput(e.target.value);
            onChange({ kind: 'sha', value: e.target.value });
          }}
          className="bg-app-bg-tertiary text-xs border border-white/5 rounded px-2 py-1 w-40 font-mono"
          placeholder="예: a1b2c3d"
        />
      )}
    </div>
  );
}

function BranchBadge({
  branch,
  isProtected
}: {
  branch: string | null;
  isProtected: boolean;
}): JSX.Element {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono',
        isProtected
          ? 'bg-app-danger/15 text-app-danger'
          : 'bg-white/5 text-app-text-muted'
      )}
    >
      <GitBranch size={10} />
      {branch ?? 'detached'}
    </div>
  );
}

// ── 트리 변환 / 필터 ──

function buildTree(allFiles: string[], statusMap: Map<string, GitFileStatus>): FileNode[] {
  const root: FileNode[] = [];
  for (const filePath of allFiles) {
    const parts = filePath.split('/');
    let currentLevel = root;
    let currentPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const isFile = i === parts.length - 1;

      let node = currentLevel.find((n) => n.name === part);
      if (!node) {
        node = {
          name: part,
          path: currentPath,
          type: isFile ? 'file' : 'dir',
          children: isFile ? undefined : []
        };
        if (isFile) {
          node.status = statusMap.get(filePath);
        }
        currentLevel.push(node);
      }
      if (!isFile && node.children) {
        currentLevel = node.children;
      }
    }
  }

  // 변경된 파일 중 현재 working tree에 없는 것(예: D=삭제, R=원본)도 트리에 포함
  for (const [path, status] of statusMap.entries()) {
    if (!findNode(root, path)) {
      addPathToTree(root, path, status);
    }
  }

  return sortTree(root);
}

function findNode(nodes: FileNode[], path: string): FileNode | null {
  const parts = path.split('/');
  let currentLevel = nodes;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const node = currentLevel.find((n) => n.name === part);
    if (!node) return null;
    if (i === parts.length - 1) return node;
    if (!node.children) return null;
    currentLevel = node.children;
  }
  return null;
}

function addPathToTree(root: FileNode[], path: string, status: GitFileStatus): void {
  const parts = path.split('/');
  let currentLevel = root;
  let currentPath = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    currentPath = currentPath ? `${currentPath}/${part}` : part;
    const isFile = i === parts.length - 1;
    let node = currentLevel.find((n) => n.name === part);
    if (!node) {
      node = {
        name: part,
        path: currentPath,
        type: isFile ? 'file' : 'dir',
        children: isFile ? undefined : []
      };
      if (isFile) node.status = status;
      currentLevel.push(node);
    }
    if (!isFile && node.children) currentLevel = node.children;
  }
}

function sortTree(nodes: FileNode[]): FileNode[] {
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  for (const n of nodes) {
    if (n.children) sortTree(n.children);
  }
  return nodes;
}

function filterTreeByChanged(nodes: FileNode[]): FileNode[] {
  const result: FileNode[] = [];
  for (const node of nodes) {
    if (node.type === 'file') {
      if (node.status) result.push(node);
    } else {
      const filteredChildren = filterTreeByChanged(node.children ?? []);
      if (filteredChildren.length > 0) {
        result.push({ ...node, children: filteredChildren });
      }
    }
  }
  return result;
}

function scopeToRef(scope: Scope): string | undefined {
  if (scope.kind === 'working') return undefined;
  if (scope.kind === 'commits') {
    const n = Number(scope.value || '0');
    return n > 0 ? `HEAD~${n}` : undefined;
  }
  if (scope.kind === 'sha') {
    const sha = (scope.value || '').trim();
    return sha || undefined;
  }
  return undefined;
}
