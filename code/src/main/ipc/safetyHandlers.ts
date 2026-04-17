import { ipcMain } from 'electron';
import { classifySql, adjustForProd, type ClassifyResult } from '@main/safety/classifier';
import { ConnectionRepo } from '@main/db/repos/connectionRepo';

/**
 * 안전장치 IPC 핸들러.
 * Renderer에서 쿼리 실행 전 위험도를 확인하고, 사용자 승인을 받은 후 실행하도록.
 */
export function registerSafetyHandlers(connRepo: ConnectionRepo): void {
  // SQL 위험도 분류 (실행 전 검사)
  ipcMain.handle(
    'safety:classify',
    (_e, connId: string, sql: string): ClassifyResult => {
      const conn = connRepo.findById(connId);
      const result = classifySql(sql);

      // 운영 DB면 등급 상향
      if (conn?.environment === 'prod') {
        return adjustForProd(result);
      }
      return result;
    }
  );

  // 드라이런은 Renderer가 safety:classify의 dryRunSql을 받아 db:query로 실행하는 방식.
  // 별도 IPC 불필요.

  // 읽기전용 연결 쓰기 차단 확인
  ipcMain.handle('safety:check-readonly', (_e, connId: string, sql: string) => {
    const conn = connRepo.findById(connId);
    if (!conn) return { blocked: true, reason: '연결을 찾을 수 없습니다.' };

    if (conn.accessMode === 'readonly') {
      const result = classifySql(sql);
      if (result.level !== 'safe') {
        return {
          blocked: true,
          reason: `이 연결은 읽기 전용 모드입니다. ${result.reason} 쿼리는 실행할 수 없습니다.`
        };
      }
    }
    return { blocked: false };
  });
}
