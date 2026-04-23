/**
 * OS 키체인 기반 비밀번호 저장 (keytar).
 * 04-기능상세/DB_연결_관리.md §1 참고.
 */

const SERVICE_NAME = 'claude-studio';
/** Phase 17: Claude API 키는 별도 account 키로 keytar에 저장 */
const CLAUDE_API_KEY_ACCOUNT = 'anthropic-api-key';

// keytar는 native 모듈이라 dynamic require 사용 (빌드 시 externalize)
function getKeytar(): typeof import('keytar') {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('keytar');
}

export async function savePassword(connectionId: string, password: string): Promise<void> {
  const keytar = getKeytar();
  await keytar.setPassword(SERVICE_NAME, connectionId, password);
}

export async function getPassword(connectionId: string): Promise<string | null> {
  const keytar = getKeytar();
  return keytar.getPassword(SERVICE_NAME, connectionId);
}

export async function deletePassword(connectionId: string): Promise<boolean> {
  const keytar = getKeytar();
  return keytar.deletePassword(SERVICE_NAME, connectionId);
}

// ── Phase 17: Claude API 키 ───────────────────────────────

export async function saveClaudeApiKey(apiKey: string): Promise<void> {
  const keytar = getKeytar();
  await keytar.setPassword(SERVICE_NAME, CLAUDE_API_KEY_ACCOUNT, apiKey);
}

export async function getClaudeApiKey(): Promise<string | null> {
  const keytar = getKeytar();
  return keytar.getPassword(SERVICE_NAME, CLAUDE_API_KEY_ACCOUNT);
}

export async function deleteClaudeApiKey(): Promise<boolean> {
  const keytar = getKeytar();
  return keytar.deletePassword(SERVICE_NAME, CLAUDE_API_KEY_ACCOUNT);
}

// ── Phase 25-B: 로그 연결 SSH 비밀번호/passphrase ─────────

function logSshAccount(sourceId: string): string {
  return `logsource-ssh-${sourceId}`;
}

export async function saveLogSshPassword(
  sourceId: string,
  password: string
): Promise<void> {
  const keytar = getKeytar();
  await keytar.setPassword(SERVICE_NAME, logSshAccount(sourceId), password);
}

export async function getLogSshPassword(sourceId: string): Promise<string | null> {
  const keytar = getKeytar();
  return keytar.getPassword(SERVICE_NAME, logSshAccount(sourceId));
}

export async function deleteLogSshPassword(sourceId: string): Promise<boolean> {
  const keytar = getKeytar();
  return keytar.deletePassword(SERVICE_NAME, logSshAccount(sourceId));
}
