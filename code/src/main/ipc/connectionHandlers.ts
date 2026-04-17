import { ipcMain } from 'electron';
import { ConnectionRepo, type ConnectionCreateParams } from '@main/db/repos/connectionRepo';
import { ProjectRepo } from '@main/db/repos/projectRepo';
import { savePassword, getPassword, deletePassword } from '@main/security/credentials';
import { createDriver } from '@main/drivers/factory';
import { writeConfigFiles, type EnvEntry } from '@main/mcp/configWriter';
import type { DbType, DbConnectionCreateInput } from '@shared/types';

/**
 * DB 연결 관련 IPC 핸들러.
 */
export function registerConnectionHandlers(
  connRepo: ConnectionRepo,
  projectRepo: ProjectRepo
): void {
  // 연결 목록 (프로젝트별)
  ipcMain.handle('connection:list', (_e, projectId: string) =>
    connRepo.listByProject(projectId)
  );

  // 연결 생성 (비밀번호 → keytar 저장 + .env/.mcp.json 갱신)
  ipcMain.handle('connection:create', async (_e, input: DbConnectionCreateInput) => {
    const { password, ...rest } = input;
    const keytarKey = `conn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const params: ConnectionCreateParams = { ...rest, keytarKey };
    const conn = connRepo.create(params);

    await savePassword(conn.id, password);

    // .env / .mcp.json 재생성
    await regenerateConfigs(connRepo, conn.projectId, projectRepo);

    return conn;
  });

  // 연결 테스트 (실제 DB 접속 확인)
  ipcMain.handle(
    'connection:test',
    async (
      _e,
      config: { dbType: DbType; host: string; port: number; username: string; password: string; databaseName: string }
    ) => {
      const driver = createDriver(config.dbType);
      try {
        await driver.connect({
          host: config.host,
          port: config.port,
          user: config.username,
          password: config.password,
          database: config.databaseName
        });
        const result = await driver.testConnection();
        await driver.close();
        return result;
      } catch (err) {
        return { ok: false, latencyMs: 0, error: (err as Error).message };
      }
    }
  );

  // 연결 삭제
  ipcMain.handle('connection:delete', async (_e, id: string) => {
    const conn = connRepo.findById(id);
    if (!conn) return false;
    await deletePassword(conn.id);
    const ok = connRepo.delete(id);
    if (ok) {
      await regenerateConfigs(connRepo, conn.projectId, projectRepo);
    }
    return ok;
  });
}

/**
 * 프로젝트의 모든 연결에 대해 .env/.mcp.json 재생성.
 */
async function regenerateConfigs(
  connRepo: ConnectionRepo,
  projectId: string,
  projectRepo: ProjectRepo
): Promise<void> {
  const project = projectRepo.findById(projectId);
  if (!project) return;

  // 대상 폴더: 백엔드 경로 우선, 없으면 프론트엔드
  const targetDir = project.codePathBackend ?? project.codePathFrontend;
  if (!targetDir) return; // 코드 경로 미설정이면 생성 불가

  const connections = connRepo.listByProject(projectId);
  const entries: EnvEntry[] = [];

  for (const conn of connections) {
    const password = await getPassword(conn.id);
    if (password) {
      entries.push({ connection: conn, password });
    }
  }

  if (entries.length > 0) {
    writeConfigFiles(targetDir, entries);
  }
}
