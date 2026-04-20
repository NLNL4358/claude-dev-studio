import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as path from 'node:path';
import type { GitChangedFile, GitFileDiff, GitFileStatus } from '@shared/types';

/**
 * git 명령 wrapper.
 * - 모든 함수는 cwd(사용자가 등록한 코드 폴더 절대경로)를 받아 git 실행
 * - 코드 폴더가 git repo의 하위 폴더인 경우 (monorepo): repo root에서 실행하되 cwd 하위만 필터
 * - 코드 폴더가 git repo가 아니면 isRepo() 가 false 반환
 * - 위험한 명령(checkout/reset/clean)은 별도 Phase 20에서 분리
 *
 * 본 service는 read-only diff/status 조회에 한정 (FR-11.1~11.4 / 11.7)
 */

const execFileAsync = promisify(execFile);

const PROTECTED_BRANCHES = new Set(['main', 'master', 'production', 'prod', 'release']);

interface GitOptions {
  cwd: string;
}

async function runGit(args: string[], opts: GitOptions): Promise<string> {
  // execFile은 셸 해석을 안 하므로 인자 인젝션 안전
  const { stdout } = await execFileAsync('git', args, {
    cwd: opts.cwd,
    maxBuffer: 50 * 1024 * 1024, // 50MB (큰 diff 대응)
    windowsHide: true
  });
  return stdout;
}

/**
 * 등록된 코드 폴더가 git repo 하위 폴더인 경우, repo root와 sub path를 추출.
 *
 * 예: cwd = `D:\proj\monorepo\backend`, repo root = `D:\proj\monorepo`
 *     → { root: 'D:/proj/monorepo', sub: 'backend' }
 *
 * cwd 자체가 repo root면 sub === '' (필터 없음).
 * git repo가 아니면 throw.
 */
export async function repoContext(
  cwd: string
): Promise<{ root: string; sub: string }> {
  const out = await runGit(['rev-parse', '--show-toplevel'], { cwd });
  const root = out.trim().replace(/\\/g, '/');
  const cwdPosix = path.resolve(cwd).replace(/\\/g, '/');
  const sub = cwdPosix === root ? '' : path.relative(root, cwdPosix).replace(/\\/g, '/');
  return { root, sub };
}

/**
 * sub 경로가 있으면 git pathspec 인자(`-- <sub>`) 추가용 배열 반환.
 */
function pathspec(sub: string): string[] {
  return sub ? ['--', sub] : [];
}

/**
 * git이 출력한 경로(repo root 기준)를 사용자 cwd 기준 경로로 변환.
 * sub가 비어있으면 그대로 반환.
 */
function relativizeToSub(filePath: string, sub: string): string {
  if (!sub) return filePath;
  if (filePath.startsWith(sub + '/')) return filePath.slice(sub.length + 1);
  if (filePath === sub) return '';
  return filePath; // sub 밖이면 그대로 (필터로 걸러져야 정상)
}

/**
 * 사용자에게 보이는 cwd 기준 경로를 git용 repo root 기준 경로로 복원.
 */
function joinSub(filePath: string, sub: string): string {
  if (!sub) return filePath;
  return `${sub}/${filePath}`;
}

/**
 * git repository 여부 확인. throw 없이 boolean 반환.
 */
export async function isRepo(cwd: string): Promise<boolean> {
  try {
    const out = await runGit(['rev-parse', '--is-inside-work-tree'], { cwd });
    return out.trim() === 'true';
  } catch {
    return false;
  }
}

/**
 * 현재 브랜치 이름. detached HEAD나 빈 repo면 null.
 */
export async function currentBranch(cwd: string): Promise<string | null> {
  try {
    const out = await runGit(['branch', '--show-current'], { cwd });
    const name = out.trim();
    return name || null;
  } catch {
    return null;
  }
}

/**
 * 운영 브랜치 여부 (FR-11.8)
 */
export function isProtectedBranch(branch: string | null): boolean {
  if (!branch) return false;
  return PROTECTED_BRANCHES.has(branch.toLowerCase());
}

/**
 * 변경된 파일 목록.
 * - ref가 없으면 working tree vs HEAD
 * - ref가 있으면 ref vs HEAD (예: 'HEAD~5')
 * - 미추적 파일도 ?? 상태로 포함
 * - cwd가 monorepo 하위 폴더면 그 폴더 내부 변경만 반환 (repo 전체 X)
 * - 출력 경로는 cwd 기준 (사용자 시점에서 자연스러운 상대 경로)
 */
export async function diffStatus(cwd: string, ref?: string): Promise<GitChangedFile[]> {
  const ctx = await repoContext(cwd);
  const opts = { cwd: ctx.root };
  const files: GitChangedFile[] = [];

  // 1) tracked 파일 변경
  const baseArgs = ref
    ? ['diff', '--name-status', `${ref}..HEAD`]
    : ['diff', '--name-status', 'HEAD'];
  const trackedOut = await runGit([...baseArgs, ...pathspec(ctx.sub)], opts);
  for (const line of trackedOut.split('\n')) {
    const parsed = parseDiffStatusLine(line);
    if (parsed) {
      files.push({
        ...parsed,
        path: relativizeToSub(parsed.path, ctx.sub),
        oldPath: parsed.oldPath ? relativizeToSub(parsed.oldPath, ctx.sub) : undefined
      });
    }
  }

  // 2) 미추적 (untracked) 파일 — working tree 비교일 때만 의미 있음
  if (!ref) {
    const untrackedOut = await runGit(
      ['ls-files', '--others', '--exclude-standard', ...pathspec(ctx.sub)],
      opts
    );
    for (const line of untrackedOut.split('\n')) {
      const p = line.trim();
      if (p) files.push({ path: relativizeToSub(p, ctx.sub), status: '??' });
    }
  }

  return files;
}

function parseDiffStatusLine(line: string): GitChangedFile | null {
  if (!line.trim()) return null;
  // 형식: "M\tpath" / "A\tpath" / "D\tpath" / "R100\told\tnew"
  const parts = line.split('\t');
  if (parts.length < 2) return null;
  const code = parts[0];
  const first = code[0] as GitFileStatus | string;

  if (first === 'R' || first === 'C') {
    // Rename or Copy: "R100\told\tnew"
    if (parts.length < 3) return null;
    return { path: parts[2], oldPath: parts[1], status: 'R' };
  }
  if (first === 'M' || first === 'A' || first === 'D') {
    return { path: parts[1], status: first as GitFileStatus };
  }
  return null;
}

/**
 * 특정 파일의 diff 비교용 콘텐츠 (before/after).
 * - filePath는 cwd 기준 상대 경로 (UI에서 보이는 그대로)
 * - 내부적으로 repo root 기준으로 변환하여 git에 전달
 * - ref가 없으면 HEAD vs working tree
 * - 미추적 파일은 before='', after=현재 파일 내용
 * - 삭제된 파일은 before=HEAD 내용, after=''
 */
export async function diffFile(
  cwd: string,
  filePath: string,
  ref?: string
): Promise<GitFileDiff> {
  const ctx = await repoContext(cwd);
  const opts = { cwd: ctx.root };
  const baseRef = ref ?? 'HEAD';
  const repoRelPath = joinSub(filePath, ctx.sub);

  // before: baseRef 시점의 파일 내용
  let before = '';
  let beforeExists = false;
  try {
    before = await runGit(['show', `${baseRef}:${repoRelPath}`], opts);
    beforeExists = true;
  } catch {
    // 파일이 baseRef에 없음 (예: 신규 추가)
  }

  // after: 비교 대상 (ref 있으면 HEAD 시점, 없으면 working tree)
  let after = '';
  let afterExists = false;
  if (ref) {
    try {
      after = await runGit(['show', `HEAD:${repoRelPath}`], opts);
      afterExists = true;
    } catch {
      // HEAD에도 없음
    }
  } else {
    // working tree 파일 직접 읽기 — repo root 기준
    try {
      const fs = await import('node:fs/promises');
      const fullPath = path.join(ctx.root, repoRelPath);
      after = await fs.readFile(fullPath, 'utf-8');
      afterExists = true;
    } catch {
      // 파일이 working tree에 없음 (삭제됨)
    }
  }

  // 바이너리 감지: NUL 바이트 포함 시 binary로 간주
  const binary = before.includes('\0') || after.includes('\0');

  return {
    before: binary ? '' : before,
    after: binary ? '' : after,
    beforeExists,
    afterExists,
    binary
  };
}

/**
 * 변경 라인 수 합계 (요약용). `git diff --shortstat`.
 * monorepo 하위 폴더면 그 폴더에 한정.
 */
export async function diffSummary(
  cwd: string,
  ref?: string
): Promise<{ filesChanged: number; insertions: number; deletions: number }> {
  try {
    const ctx = await repoContext(cwd);
    const baseArgs = ref
      ? ['diff', '--shortstat', `${ref}..HEAD`]
      : ['diff', '--shortstat', 'HEAD'];
    const out = await runGit([...baseArgs, ...pathspec(ctx.sub)], { cwd: ctx.root });
    return parseShortstat(out);
  } catch {
    return { filesChanged: 0, insertions: 0, deletions: 0 };
  }
}

function parseShortstat(out: string): { filesChanged: number; insertions: number; deletions: number } {
  // 예: " 3 files changed, 24 insertions(+), 12 deletions(-)"
  const filesMatch = out.match(/(\d+) files? changed/);
  const insMatch = out.match(/(\d+) insertions?\(\+\)/);
  const delMatch = out.match(/(\d+) deletions?\(-\)/);
  return {
    filesChanged: filesMatch ? Number(filesMatch[1]) : 0,
    insertions: insMatch ? Number(insMatch[1]) : 0,
    deletions: delMatch ? Number(delMatch[1]) : 0
  };
}

/**
 * 프로젝트의 전체 파일 목록 (tracked + untracked, .gitignore 적용).
 * 옵션 B 통합 viewer용 (FR-11.1 확장).
 * monorepo 하위 폴더면 그 폴더 내부만, 출력은 cwd 기준 상대 경로.
 */
export async function listAllFiles(cwd: string): Promise<string[]> {
  const ctx = await repoContext(cwd);
  const opts = { cwd: ctx.root };
  const tracked = await runGit(['ls-files', ...pathspec(ctx.sub)], opts);
  const untracked = await runGit(
    ['ls-files', '--others', '--exclude-standard', ...pathspec(ctx.sub)],
    opts
  );
  const set = new Set<string>();
  for (const line of tracked.split('\n')) {
    const t = line.trim();
    if (t) set.add(relativizeToSub(t, ctx.sub));
  }
  for (const line of untracked.split('\n')) {
    const t = line.trim();
    if (t) set.add(relativizeToSub(t, ctx.sub));
  }
  return Array.from(set).sort();
}

/**
 * 단일 파일 되돌리기 (FR-11.5).
 * - tracked 파일: `git checkout HEAD -- <file>` → HEAD 상태로 복원
 * - untracked 파일: `git clean -f -- <file>` → 파일 삭제
 * 호출자는 사전에 사용자 확인을 받아야 한다 (확인 다이얼로그).
 */
export async function checkoutFile(cwd: string, filePath: string): Promise<void> {
  const ctx = await repoContext(cwd);
  const repoRelPath = joinSub(filePath, ctx.sub);
  await runGit(['checkout', 'HEAD', '--', repoRelPath], { cwd: ctx.root });
}

/**
 * 미추적 파일 삭제 (`git clean`).
 */
export async function cleanFile(cwd: string, filePath: string): Promise<void> {
  const ctx = await repoContext(cwd);
  const repoRelPath = joinSub(filePath, ctx.sub);
  await runGit(['clean', '-f', '--', repoRelPath], { cwd: ctx.root });
}

/**
 * 사용자 폴더(cwd) 내부의 모든 변경 되돌리기 (FR-11.6).
 * - tracked 파일은 HEAD 상태로 복원
 * - 미추적 파일은 별도. 본 함수에서는 제거하지 않는다 (cleanAll 별도)
 *
 * 매우 위험. 호출자는 폴더명 재입력 등 강한 확인을 받아야 한다.
 */
export async function checkoutAll(cwd: string): Promise<void> {
  const ctx = await repoContext(cwd);
  const target = ctx.sub || '.';
  await runGit(['checkout', 'HEAD', '--', target], { cwd: ctx.root });
}

/**
 * 사용자 폴더(cwd) 내부의 미추적 파일 모두 삭제 (`git clean -f`).
 * checkoutAll과 함께 쓰면 완전 초기화. 매우 위험.
 */
export async function cleanAll(cwd: string): Promise<void> {
  const ctx = await repoContext(cwd);
  const target = ctx.sub || '.';
  await runGit(['clean', '-f', '--', target], { cwd: ctx.root });
}

/**
 * 외부 에디터로 파일 열기 (FR-11.9).
 * editorCmd는 시스템 PATH에 있어야 한다 ('code', 'cursor', 'subl' 등).
 * 절대 경로로 변환하여 spawn (detached, 즉시 분리).
 */
export async function openInEditor(
  cwd: string,
  filePath: string,
  editorCmd: string
): Promise<void> {
  const { spawn } = await import('node:child_process');
  const ctx = await repoContext(cwd);
  const fullPath = path.join(ctx.root, joinSub(filePath, ctx.sub));

  const child = spawn(editorCmd, [fullPath], {
    cwd: ctx.root,
    detached: true,
    stdio: 'ignore',
    shell: true,
    windowsHide: true
  });
  child.unref();
}

/**
 * working tree의 단일 파일 read-only로 읽기.
 * 옵션 B 통합 viewer에서 변경 없는 파일을 보여주기 위함.
 *
 * filePath는 cwd 기준 상대 경로 (UI에서 보이는 그대로).
 * 보안: 결과 경로는 cwd 내부로 한정 (path traversal 방지).
 */
export async function readWorkingFile(
  cwd: string,
  filePath: string
): Promise<{ content: string; binary: boolean }> {
  const fs = await import('node:fs/promises');

  const fullPath = path.resolve(cwd, filePath);
  const cwdResolved = path.resolve(cwd);
  if (!fullPath.startsWith(cwdResolved + path.sep) && fullPath !== cwdResolved) {
    throw new Error('파일 경로가 프로젝트 폴더 밖을 가리킵니다.');
  }

  const buf = await fs.readFile(fullPath);
  // NUL 바이트 포함이면 binary
  const binary = buf.includes(0);
  if (binary) return { content: '', binary: true };
  return { content: buf.toString('utf-8'), binary: false };
}
