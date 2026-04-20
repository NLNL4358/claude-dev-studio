import { DiffEditor as MonacoDiffEditor, type DiffOnMount } from '@monaco-editor/react';
import { useCallback } from 'react';

interface Props {
  /** 비교 기준 (이전, HEAD 측) */
  original: string;
  /** 비교 대상 (새, working tree 측) */
  modified: string;
  /** 파일 확장자 또는 명시적 언어 (예: 'typescript', 'javascript', 'json') */
  language?: string;
  /** 컨테이너 높이 (기본: 100%) */
  height?: string | number;
}

/**
 * Monaco Editor의 DiffEditor (read-only).
 * 본 앱의 코드 변경 뷰어 (FR-11) 전용.
 *
 * 특징:
 * - VSCode와 동일한 split-view diff
 * - 다크 테마 (vs-dark)
 * - 양쪽 모두 read-only — 편집은 외부 IDE에서 (ADR-0006)
 */
export default function DiffEditor({
  original,
  modified,
  language,
  height = '100%'
}: Props): JSX.Element {
  const handleMount: DiffOnMount = useCallback((_editor, _monaco) => {
    // 향후 추가 옵션 필요 시 여기서 처리
  }, []);

  return (
    <MonacoDiffEditor
      height={height}
      language={language ?? guessLanguage(undefined)}
      original={original}
      modified={modified}
      theme="vs-dark"
      onMount={handleMount}
      options={{
        readOnly: true,
        renderSideBySide: true,
        minimap: { enabled: false },
        fontSize: 12,
        lineNumbers: 'on',
        scrollBeyondLastLine: false,
        automaticLayout: true,
        diffWordWrap: 'off',
        wordWrap: 'on',
        renderWhitespace: 'selection',
        // 큰 diff 성능 보호
        ignoreTrimWhitespace: false
      }}
      loading={
        <div className="flex items-center justify-center h-full text-app-text-muted text-xs">
          에디터 로딩 중...
        </div>
      }
    />
  );
}

/**
 * 파일 경로의 확장자로 monaco language 추정.
 * 외부에서 import해서 CodeChangesView가 활용한다.
 */
export function guessLanguage(filePath: string | undefined): string {
  if (!filePath) return 'plaintext';
  const ext = filePath.toLowerCase().split('.').pop();
  switch (ext) {
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'json':
      return 'json';
    case 'css':
      return 'css';
    case 'scss':
    case 'sass':
      return 'scss';
    case 'less':
      return 'less';
    case 'html':
    case 'htm':
      return 'html';
    case 'md':
    case 'markdown':
      return 'markdown';
    case 'py':
      return 'python';
    case 'java':
      return 'java';
    case 'go':
      return 'go';
    case 'rs':
      return 'rust';
    case 'rb':
      return 'ruby';
    case 'php':
      return 'php';
    case 'sql':
      return 'sql';
    case 'sh':
    case 'bash':
    case 'zsh':
      return 'shell';
    case 'yml':
    case 'yaml':
      return 'yaml';
    case 'xml':
      return 'xml';
    case 'svg':
      return 'xml';
    case 'vue':
      return 'html';
    default:
      return 'plaintext';
  }
}
