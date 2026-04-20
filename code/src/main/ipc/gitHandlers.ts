import { ipcMain } from 'electron';
import * as git from '@main/git/gitService';
import type { ProjectRepo } from '@main/db/repos/projectRepo';
import type { GitRepoInfo } from '@shared/types';

/**
 * 코드 변경 뷰어 IPC 핸들러 (FR-11).
 * read-only: status / diff 조회만. 롤백·외부 IDE 연동은 Phase 20.
 */

function pickCodePath(projectId: string, projectRepo: ProjectRepo): string | null {
  const project = projectRepo.findById(projectId);
  if (!project) return null;
  return project.codePathBackend ?? project.codePathFrontend ?? null;
}

export function registerGitHandlers(projectRepo: ProjectRepo): void {
  // repo 정보 (브랜치 + 보호 여부)
  ipcMain.handle('git:repoInfo', async (_e, projectId: string): Promise<GitRepoInfo> => {
    const cwd = pickCodePath(projectId, projectRepo);
    if (!cwd) {
      return { isRepo: false, cwd: null, branch: null, isProtected: false };
    }
    const isRepoOk = await git.isRepo(cwd);
    if (!isRepoOk) {
      return { isRepo: false, cwd, branch: null, isProtected: false };
    }
    const branch = await git.currentBranch(cwd);
    return {
      isRepo: true,
      cwd,
      branch,
      isProtected: git.isProtectedBranch(branch)
    };
  });

  // 변경된 파일 목록
  ipcMain.handle(
    'git:diffStatus',
    async (_e, projectId: string, ref?: string) => {
      const cwd = pickCodePath(projectId, projectRepo);
      if (!cwd) return [];
      try {
        return await git.diffStatus(cwd, ref);
      } catch (err) {
        throw new Error(`git diff status 실패: ${(err as Error).message}`);
      }
    }
  );

  // 특정 파일 diff
  ipcMain.handle(
    'git:diffFile',
    async (_e, projectId: string, filePath: string, ref?: string) => {
      const cwd = pickCodePath(projectId, projectRepo);
      if (!cwd) {
        return {
          before: '',
          after: '',
          beforeExists: false,
          afterExists: false,
          binary: false
        };
      }
      try {
        return await git.diffFile(cwd, filePath, ref);
      } catch (err) {
        throw new Error(`git diff file 실패: ${(err as Error).message}`);
      }
    }
  );

  // 변경 라인 수 요약
  ipcMain.handle(
    'git:diffSummary',
    async (_e, projectId: string, ref?: string) => {
      const cwd = pickCodePath(projectId, projectRepo);
      if (!cwd) return { filesChanged: 0, insertions: 0, deletions: 0 };
      return git.diffSummary(cwd, ref);
    }
  );

  // 프로젝트 전체 파일 목록 (옵션 B 통합 viewer)
  ipcMain.handle('git:listAllFiles', async (_e, projectId: string) => {
    const cwd = pickCodePath(projectId, projectRepo);
    if (!cwd) return [];
    try {
      return await git.listAllFiles(cwd);
    } catch (err) {
      throw new Error(`파일 목록 조회 실패: ${(err as Error).message}`);
    }
  });

  // working tree의 단일 파일 read-only 콘텐츠 (변경 없는 파일 표시용)
  ipcMain.handle(
    'git:readFile',
    async (_e, projectId: string, filePath: string) => {
      const cwd = pickCodePath(projectId, projectRepo);
      if (!cwd) return { content: '', binary: false };
      try {
        return await git.readWorkingFile(cwd, filePath);
      } catch (err) {
        throw new Error(`파일 읽기 실패: ${(err as Error).message}`);
      }
    }
  );

  // ── Phase 20: 롤백 / 외부 IDE ──

  // 단일 파일 되돌리기 (tracked → checkout, untracked → clean)
  ipcMain.handle(
    'git:checkoutFile',
    async (_e, projectId: string, filePath: string, isUntracked: boolean) => {
      const cwd = pickCodePath(projectId, projectRepo);
      if (!cwd) throw new Error('코드 경로가 설정되지 않았습니다.');
      if (isUntracked) {
        await git.cleanFile(cwd, filePath);
      } else {
        await git.checkoutFile(cwd, filePath);
      }
      return { ok: true };
    }
  );

  // 사용자 폴더 내부 전체 되돌리기 + 미추적 파일 정리
  ipcMain.handle(
    'git:checkoutAll',
    async (_e, projectId: string, includeUntracked: boolean) => {
      const cwd = pickCodePath(projectId, projectRepo);
      if (!cwd) throw new Error('코드 경로가 설정되지 않았습니다.');
      await git.checkoutAll(cwd);
      if (includeUntracked) {
        await git.cleanAll(cwd);
      }
      return { ok: true };
    }
  );

  // 외부 에디터로 파일 열기
  ipcMain.handle(
    'git:openInEditor',
    async (_e, projectId: string, filePath: string, editorCmd: string) => {
      const cwd = pickCodePath(projectId, projectRepo);
      if (!cwd) throw new Error('코드 경로가 설정되지 않았습니다.');
      await git.openInEditor(cwd, filePath, editorCmd);
      return { ok: true };
    }
  );
}
