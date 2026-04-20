import { app } from 'electron';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * 임시 파일 헬퍼.
 *
 * 용도: Claude CLI에 시스템 프롬프트 텍스트를 args로 직접 전달하면
 * cmd.exe shell quoting이 깨져 사용자 메시지까지 망가뜨림.
 * 텍스트를 파일에 쓰고 `--append-system-prompt-file=<path>` 형태로 경로만 전달하면
 * args가 짧고 안전해진다.
 *
 * 파일은 app.getPath('temp')/claude-dev-studio/ 아래에 생성.
 * 사용자/세션이 정리되거나 앱 종료 시 cleanup 호출 필수.
 */

function tempDir(): string {
  return join(app.getPath('temp'), 'claude-dev-studio');
}

async function ensureTempDir(): Promise<string> {
  const dir = tempDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/**
 * 시스템 프롬프트 텍스트를 임시 파일에 쓰고 그 경로 반환.
 * 호출자는 사용 후 cleanupTempFile(path)로 정리해야 한다.
 */
export async function writeTempPromptFile(content: string, prefix = 'prompt'): Promise<string> {
  const dir = await ensureTempDir();
  const filePath = join(dir, `${prefix}-${randomUUID()}.txt`);
  await fs.writeFile(filePath, content, 'utf-8');
  return filePath;
}

/**
 * 임시 파일 삭제. 실패해도 무시 (best-effort).
 */
export async function cleanupTempFile(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath);
  } catch {
    /* 무시 */
  }
}

/**
 * temp dir 안의 모든 파일 삭제 (앱 종료 시).
 */
export async function cleanupAllTempFiles(): Promise<void> {
  try {
    const dir = tempDir();
    const entries = await fs.readdir(dir);
    await Promise.all(entries.map((e) => fs.unlink(join(dir, e)).catch(() => undefined)));
  } catch {
    /* 무시 */
  }
}
