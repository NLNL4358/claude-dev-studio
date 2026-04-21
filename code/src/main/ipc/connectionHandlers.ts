import { ipcMain } from 'electron';
import { ConnectionRepo, type ConnectionCreateParams } from '@main/db/repos/connectionRepo';
import { ProjectRepo } from '@main/db/repos/projectRepo';
import { savePassword, getPassword, deletePassword } from '@main/security/credentials';
import { createDriver } from '@main/drivers/factory';
import { writeConfigFiles, type EnvEntry } from '@main/mcp/configWriter';
import { getMcpServerEntry } from '@main/mcp-server/runner';
import { invalidateDriverCache } from '@main/ipc/dbViewerHandlers';
import type { DbType, DbConnectionCreateInput, DbConnectionUpdateInput } from '@shared/types';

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
  // password가 빈 문자열이고 existingId가 주어지면 keytar에서 기존 비밀번호 사용 (수정 모드 대응)
  ipcMain.handle(
    'connection:test',
    async (
      _e,
      config: {
        dbType: DbType;
        host: string;
        port: number;
        username: string;
        password: string;
        databaseName: string;
        existingId?: string;
      }
    ) => {
      let password = config.password;
      if (!password && config.existingId) {
        const stored = await getPassword(config.existingId);
        if (stored) password = stored;
      }

      if (!password) {
        return {
          ok: false,
          latencyMs: 0,
          error: '비밀번호가 필요합니다. (수정 모드에서 비번을 비우면 저장된 비번을 사용하지만, 저장된 비번도 없습니다.)'
        };
      }

      const driver = createDriver(config.dbType);
      try {
        await driver.connect({
          host: config.host,
          port: config.port,
          user: config.username,
          password,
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

  // 연결 수정 (비밀번호는 입력된 경우에만 갱신)
  ipcMain.handle(
    'connection:update',
    async (_e, id: string, patch: DbConnectionUpdateInput) => {
      const existing = connRepo.findById(id);
      if (!existing) return null;

      const { password, ...rest } = patch;
      const updated = connRepo.update(id, rest);

      if (password !== undefined && password !== '') {
        await savePassword(id, password);
      }

      // 캐시된 드라이버 무효화 (다음 호출에서 새 설정으로 재연결)
      await invalidateDriverCache(id);

      // .env / .mcp.json 재생성
      await regenerateConfigs(connRepo, existing.projectId, projectRepo);

      return updated;
    }
  );

  // 연결 삭제
  ipcMain.handle('connection:delete', async (_e, id: string) => {
    const conn = connRepo.findById(id);
    if (!conn) return false;
    await invalidateDriverCache(id);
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

  // 항상 자체 MCP 서버 등록 (DB 연결 없어도 본 앱 도구는 사용 가능)
  writeConfigFiles(targetDir, entries, getMcpServerEntry());
}
