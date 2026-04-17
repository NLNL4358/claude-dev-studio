/**
 * OS 키체인 기반 비밀번호 저장 (keytar).
 * 04-기능상세/DB_연결_관리.md §1 참고.
 */

const SERVICE_NAME = 'claude-dev-studio';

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
