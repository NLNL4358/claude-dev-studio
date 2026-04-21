/**
 * SQL 실행 전 안전장치 게이트.
 * - readonly 연결의 쓰기 쿼리 차단
 * - 위험도 분류 (운영 DB는 등급 상향)
 * - critical/high (+ prod의 medium)는 사용자 확인 다이얼로그 대기
 *
 * 본 모듈은 DB 뷰어 IPC와 MCP 서버 도구 양쪽에서 공통으로 호출된다.
 */

import { ipcMain, type BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import { classifySql, adjustForProd, type ClassifyResult, type RiskLevel } from './classifier';
import type { DbConnection } from '@shared/types';

export interface SafetyConfirmPayload {
  requestId: string;
  level: RiskLevel;
  reason: string;
  sql: string;
  connectionAlias: string;
  databaseName: string;
  environment: string;
  /** prod 환경이면 DB명 재입력 강제 */
  requireDbName: boolean;
  /** 쿼리 출처 — 'user'는 DB 뷰어 SQL 에디터, 'claude'는 MCP 도구 */
  source: 'user' | 'claude';
}

interface PendingEntry {
  resolve: (approved: boolean) => void;
  databaseName: string;
  requireDbName: boolean;
  timeout: NodeJS.Timeout;
}

const pending = new Map<string, PendingEntry>();

export type SafetyGateResult =
  | { proceed: true; classification: ClassifyResult }
  | { proceed: false; error: string; classification: ClassifyResult };

export function registerSafetyGateHandlers(): void {
  ipcMain.handle(
    'safety:confirm-response',
    (
      _e,
      response: { requestId: string; approved: boolean; typedDbName?: string }
    ): { ok: boolean } => {
      const entry = pending.get(response.requestId);
      if (!entry) return { ok: false };
      pending.delete(response.requestId);
      clearTimeout(entry.timeout);

      let approved = response.approved;
      if (approved && entry.requireDbName) {
        if ((response.typedDbName ?? '').trim() !== entry.databaseName) {
          approved = false;
        }
      }
      entry.resolve(approved);
      return { ok: true };
    }
  );
}

export async function gateSql(
  getMainWindow: () => BrowserWindow | null,
  ctx: { conn: DbConnection; sql: string; source: 'user' | 'claude' }
): Promise<SafetyGateResult> {
  const { conn, sql, source } = ctx;

  let classification = classifySql(sql);
  const isProd = conn.environment === 'prod';
  if (isProd) classification = adjustForProd(classification);

  // 읽기 전용 연결은 SELECT 외 전부 차단 (다이얼로그 없이 즉시 실패)
  if (conn.accessMode === 'readonly' && classification.level !== 'safe') {
    return {
      proceed: false,
      error: `이 연결은 읽기 전용 모드입니다. ${classification.reason} 쿼리는 실행할 수 없습니다.`,
      classification
    };
  }

  const needsConfirm =
    classification.level === 'critical' ||
    classification.level === 'high' ||
    (isProd && classification.level === 'medium');

  if (!needsConfirm) {
    return { proceed: true, classification };
  }

  const win = getMainWindow();
  if (!win || win.isDestroyed()) {
    return {
      proceed: false,
      error: '메인 창이 활성화되지 않아 위험 쿼리 확인을 받을 수 없습니다.',
      classification
    };
  }

  const requestId = randomUUID();
  const payload: SafetyConfirmPayload = {
    requestId,
    level: classification.level,
    reason: classification.reason,
    sql,
    connectionAlias: conn.alias,
    databaseName: conn.databaseName,
    environment: conn.environment,
    requireDbName: isProd,
    source
  };

  const approved = await new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => {
      pending.delete(requestId);
      resolve(false);
    }, 2 * 60 * 1000);
    pending.set(requestId, {
      resolve,
      databaseName: conn.databaseName,
      requireDbName: isProd,
      timeout
    });
    win.webContents.send('safety:confirm-required', payload);
  });

  if (!approved) {
    return {
      proceed: false,
      error: '사용자가 쿼리 실행을 거부했습니다.',
      classification
    };
  }
  return { proceed: true, classification };
}
