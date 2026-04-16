import { ipcMain } from 'electron';
import { ProjectRepo } from '@main/db/repos/projectRepo';
import type { ProjectCreateInput, ProjectUpdateInput } from '@shared/types';

/**
 * 프로젝트 관련 IPC 핸들러 등록.
 */
export function registerProjectHandlers(repo: ProjectRepo): void {
  ipcMain.handle('project:list', () => repo.list());

  ipcMain.handle('project:create', (_e, input: ProjectCreateInput) => repo.create(input));

  ipcMain.handle('project:update', (_e, id: string, patch: ProjectUpdateInput) =>
    repo.update(id, patch)
  );

  ipcMain.handle('project:delete', (_e, id: string) => repo.delete(id));

  ipcMain.handle('project:get', (_e, id: string) => repo.findById(id));
}
