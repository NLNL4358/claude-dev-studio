import { app } from 'electron';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import type { ClaudeStatusInfo } from '@shared/types';

/**
 * Claude 인증 결과를 disk에 캐시 (FR-10.1 UX 보강).
 *
 * 매 앱 시작마다 verifyAuth(토큰 비용 발생)를 호출하지 않도록,
 * 한 번 [인증 확인]에 성공하면 그 결과를 N시간 캐시한다.
 * 다음 시작 시 캐시가 유효하면 status를 'authenticated'로 즉시 보강.
 */

const CACHE_FILENAME = 'claude-auth-cache.json';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6시간

interface CachedAuth {
  status: 'authenticated' | 'not_authenticated';
  authMode?: 'oauth' | 'api-key' | 'unknown';
  cliPath?: string;
  version?: string;
  verifiedAt: number;
}

function cachePath(): string {
  return join(app.getPath('userData'), CACHE_FILENAME);
}

export async function readAuthCache(): Promise<CachedAuth | null> {
  try {
    const buf = await fs.readFile(cachePath(), 'utf-8');
    const data = JSON.parse(buf) as CachedAuth;
    if (Date.now() - data.verifiedAt > CACHE_TTL_MS) return null; // 만료
    return data;
  } catch {
    return null; // 파일 없거나 깨짐
  }
}

export async function writeAuthCache(data: CachedAuth): Promise<void> {
  try {
    await fs.writeFile(cachePath(), JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // 캐시 쓰기 실패는 무시 (best-effort)
  }
}

export async function clearAuthCache(): Promise<void> {
  try {
    await fs.unlink(cachePath());
  } catch {
    /* 무시 */
  }
}

/**
 * detectClaudeStatus 결과에 disk 캐시된 인증 정보를 머지.
 * - 'installed' 상태에 캐시가 있으면 'authenticated'로 보강
 * - 다른 상태(not_installed, error, version_too_low)는 그대로 유지
 * - 캐시의 cliPath/version과 현재 detect 결과가 다르면 캐시 무효 (CLI 재설치/업데이트 케이스)
 */
export async function applyAuthCache(info: ClaudeStatusInfo): Promise<ClaudeStatusInfo> {
  if (info.status !== 'installed') return info;
  const cached = await readAuthCache();
  if (!cached || cached.status !== 'authenticated') return info;

  // 버전이 바뀌었으면 캐시 무효 (재인증 필요)
  if (cached.version && info.version && cached.version !== info.version) {
    await clearAuthCache();
    return info;
  }

  return {
    ...info,
    status: 'authenticated',
    authMode: cached.authMode ?? info.authMode
  };
}
