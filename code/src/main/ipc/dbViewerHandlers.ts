import { ipcMain, type BrowserWindow } from 'electron';
import { createDriver } from '@main/drivers/factory';
import { getPassword } from '@main/security/credentials';
import { ConnectionRepo } from '@main/db/repos/connectionRepo';
import { QueryHistoryRepo } from '@main/db/repos/queryHistoryRepo';
import type { IDbDriver } from '@main/drivers/base';
import { gateSql } from '@main/safety/safetyGate';

/**
 * DB 뷰어 관련 IPC 핸들러.
 * L1: 테이블 목록/구조, 쿼리 실행
 * L2: 쿼리 히스토리 조회
 */

const driverCache = new Map<string, IDbDriver>();

async function getOrCreateDriver(
  connId: string,
  connRepo: ConnectionRepo
): Promise<IDbDriver> {
  const cached = driverCache.get(connId);
  if (cached) return cached;

  const conn = connRepo.findById(connId);
  if (!conn) throw new Error('연결을 찾을 수 없습니다.');

  const password = await getPassword(conn.id);
  if (!password) throw new Error('비밀번호를 찾을 수 없습니다. 연결을 다시 설정하세요.');

  const driver = createDriver(conn.dbType);
  await driver.connect({
    host: conn.host,
    port: conn.port,
    user: conn.username,
    password,
    database: conn.databaseName
  });
  driverCache.set(connId, driver);
  return driver;
}

export function registerDbViewerHandlers(
  connRepo: ConnectionRepo,
  historyRepo: QueryHistoryRepo,
  getMainWindow: () => BrowserWindow | null
): void {
  // 테이블 목록
  ipcMain.handle('db:tables', async (_e, connId: string) => {
    const driver = await getOrCreateDriver(connId, connRepo);
    return driver.getTables();
  });

  // 테이블 컬럼 구조
  ipcMain.handle('db:columns', async (_e, connId: string, tableName: string) => {
    const driver = await getOrCreateDriver(connId, connRepo);
    return driver.getColumns(tableName);
  });

  // 쿼리 실행 + 히스토리 기록 (Phase 24: safety gate 자동 통과)
  ipcMain.handle(
    'db:query',
    async (_e, connId: string, sql: string, sessionId?: string) => {
      const conn = connRepo.findById(connId);
      if (!conn) {
        return {
          ok: false,
          error: '연결을 찾을 수 없습니다.',
          rows: [],
          fields: [],
          executionTimeMs: 0
        };
      }
      const gate = await gateSql(getMainWindow, { conn, sql, source: 'user' });
      if (!gate.proceed) {
        historyRepo.record({
          connectionId: connId,
          sessionId: sessionId ?? null,
          queryText: sql,
          durationMs: 0,
          status: 'failure',
          errorMessage: gate.error
        });
        return { ok: false, error: gate.error, rows: [], fields: [], executionTimeMs: 0 };
      }
      const driver = await getOrCreateDriver(connId, connRepo);
      const start = Date.now();
      try {
        const result = await driver.query(sql);
        historyRepo.record({
          connectionId: connId,
          sessionId: sessionId ?? null,
          queryText: sql,
          affectedRows: result.affectedRows ?? null,
          durationMs: result.executionTimeMs,
          status: 'success'
        });
        return { ok: true, ...result };
      } catch (err) {
        const errorMessage = (err as Error).message;
        historyRepo.record({
          connectionId: connId,
          sessionId: sessionId ?? null,
          queryText: sql,
          durationMs: Date.now() - start,
          status: 'failure',
          errorMessage
        });
        return { ok: false, error: errorMessage, rows: [], fields: [], executionTimeMs: Date.now() - start };
      }
    }
  );

  // 히스토리 조회
  ipcMain.handle('db:history', (_e, connId: string, limit?: number) => {
    return historyRepo.list({ connectionId: connId, limit: limit ?? 50 });
  });

  // 드라이버 캐시 정리
  ipcMain.handle('db:disconnect', async (_e, connId: string) => {
    const driver = driverCache.get(connId);
    if (driver) {
      await driver.close();
      driverCache.delete(connId);
    }
    return { ok: true };
  });
}

export async function closeAllDrivers(): Promise<void> {
  for (const [, driver] of driverCache) {
    await driver.close();
  }
  driverCache.clear();
}

/**
 * 특정 연결의 캐시된 드라이버 무효화 (연결 정보 수정·삭제 시 호출).
 */
export async function invalidateDriverCache(connId: string): Promise<void> {
  const driver = driverCache.get(connId);
  if (driver) {
    try {
      await driver.close();
    } catch {
      /* close 실패해도 캐시에서는 제거 */
    }
    driverCache.delete(connId);
  }
}
