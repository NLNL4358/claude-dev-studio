/**
 * 앱 이름 변경 마이그레이션 (claude-dev-studio → claude-studio).
 * 한 번만 실행되어도 idempotent (이미 이전된 경우 no-op).
 *
 * 마이그레이션 대상:
 * 1. userData 폴더 (data.db, auth-cache.json 등) — 새 경로로 복사
 * 2. keytar — 서비스명을 옛 'claude-dev-studio' → 새 'claude-studio'로 이전
 *
 * 옛 데이터는 안전하게 보존 (사용자가 수동 정리). 새 폴더가 이미 있으면 건드리지 않음.
 */

import { app } from 'electron';
import { existsSync, cpSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OLD_NAME = 'claude-dev-studio';
const NEW_NAME = 'claude-studio';

/** userData 폴더 마이그레이션. setupDatabase() 호출 전에 실행해야 함. */
export function migrateUserDataFolder(): void {
  const newPath = app.getPath('userData');
  // Electron이 부팅 시 빈 userData 폴더(Local Storage 등)를 미리 만들 수 있으므로
  // 폴더 존재 여부가 아니라 핵심 파일(data.db) 존재 여부로 판단.
  const newDataDb = join(newPath, 'data.db');
  if (existsSync(newDataDb)) {
    console.log('[migrate] userData/data.db 이미 존재:', newDataDb, '— 스킵');
    return;
  }
  const oldPath = join(dirname(newPath), OLD_NAME);
  const oldDataDb = join(oldPath, 'data.db');
  if (!existsSync(oldDataDb)) {
    console.log('[migrate] 옛 data.db 없음 — 신규 사용자, 스킵');
    return;
  }
  try {
    // 새 폴더가 비어있더라도 cpSync는 추가 파일만 복사 (기존 빈 하위폴더는 보존)
    cpSync(oldPath, newPath, { recursive: true });
    console.log('[migrate] userData 복사 완료:', oldPath, '→', newPath);
    console.log('[migrate] 옛 폴더는 안전하게 보존됨 (수동 삭제 가능).');
  } catch (err) {
    console.error('[migrate] userData 복사 실패:', err);
  }
}

/**
 * keytar 마이그레이션. DB 초기화 후 호출 (connection IDs 알기 위해).
 * 옛 서비스명의 entries → 새 서비스명으로 복사 + 옛 entries 삭제.
 */
export async function migrateKeytarService(
  connectionIds: string[]
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const keytar = require('keytar') as typeof import('keytar');

  // DB 연결 비밀번호 마이그레이션
  let movedConns = 0;
  for (const id of connectionIds) {
    try {
      const oldPwd = await keytar.getPassword(OLD_NAME, id);
      if (!oldPwd) continue;
      const existing = await keytar.getPassword(NEW_NAME, id);
      if (existing) continue; // 이미 새 위치에 있음
      await keytar.setPassword(NEW_NAME, id, oldPwd);
      await keytar.deletePassword(OLD_NAME, id);
      movedConns++;
    } catch (err) {
      console.warn('[migrate] keytar conn 이전 실패:', id, (err as Error).message);
    }
  }
  if (movedConns > 0) console.log(`[migrate] keytar DB 비번 ${movedConns}건 이전`);

  // Claude API 키 마이그레이션
  try {
    const apiKey = await keytar.getPassword(OLD_NAME, 'anthropic-api-key');
    if (apiKey && !(await keytar.getPassword(NEW_NAME, 'anthropic-api-key'))) {
      await keytar.setPassword(NEW_NAME, 'anthropic-api-key', apiKey);
      await keytar.deletePassword(OLD_NAME, 'anthropic-api-key');
      console.log('[migrate] keytar API 키 이전');
    }
  } catch (err) {
    console.warn('[migrate] keytar API 키 이전 실패:', (err as Error).message);
  }
}
