/**
 * 콤마 분리 단순 glob → 정규식 변환 (Phase 25-B-folder).
 *
 * 지원: '*', '?'  (literal). 빈 문자열 → 모든 파일 매치.
 * 비범위(v2): '**', '[abc]', '{a,b}' 등 복잡한 glob.
 */

const META_RE = /[.+^${}()|[\]\\]/g;

export function buildFilePatternMatcher(pattern: string): (name: string) => boolean {
  const parts = pattern
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return () => true;
  const reSrc = parts
    .map((p) => p.replace(META_RE, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.'))
    .join('|');
  const re = new RegExp(`^(?:${reSrc})$`, 'i');
  return (name) => re.test(name);
}

/** 숨김/시스템 파일 기본 제외 (v2에서 토글 가능). */
export function isHiddenName(name: string): boolean {
  return name.startsWith('.');
}
