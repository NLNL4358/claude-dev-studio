import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Electron 메인 프로세스의 PATH를 보강한다.
 * - Windows GUI Electron 앱은 사용자가 새로 추가한 PATH 항목을 자주 누락한다 (시스템 부팅 시점 환경)
 * - 특히 npm global bin (`%APPDATA%\npm`)이 누락되면 `claude` 같은 글로벌 CLI를 spawn하지 못함
 *
 * 본 함수는 앱 시작 시 한 번만 호출. 실패해도 무시 (PATH 보강은 best-effort).
 */
export async function setupPath(): Promise<void> {
  await Promise.all([ensureNpmGlobalBin(), ensureCommonWindowsPaths()]);
}

async function ensureNpmGlobalBin(): Promise<void> {
  try {
    const { stdout } = await execFileAsync('npm', ['config', 'get', 'prefix'], {
      shell: true,
      windowsHide: true,
      timeout: 5000
    });
    const prefix = stdout.trim();
    if (!prefix) return;

    // Windows: prefix 자체가 글로벌 bin 폴더 (claude.cmd 등이 직접 위치)
    // macOS/Linux: prefix/bin 가 글로벌 bin 폴더
    const binDir = process.platform === 'win32' ? prefix : `${prefix}/bin`;
    addToPath(binDir);
  } catch {
    // npm 자체가 없으면 무시 (사용자 PC에 npm이 없는 경우)
  }
}

function ensureCommonWindowsPaths(): Promise<void> {
  if (process.platform !== 'win32') return Promise.resolve();
  const home = process.env.USERPROFILE ?? process.env.HOME;
  const appData = process.env.APPDATA;
  const candidates: string[] = [];
  if (appData) candidates.push(`${appData}\\npm`);
  if (home) candidates.push(`${home}\\AppData\\Roaming\\npm`);
  for (const p of candidates) addToPath(p);
  return Promise.resolve();
}

function addToPath(dir: string): void {
  if (!dir) return;
  const sep = process.platform === 'win32' ? ';' : ':';
  const current = process.env.PATH ?? '';
  // 이미 들어있으면 중복 회피
  const segments = current.split(sep).map((s) => s.trim()).filter(Boolean);
  if (segments.some((s) => normalize(s) === normalize(dir))) return;
  process.env.PATH = `${dir}${sep}${current}`;
}

function normalize(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
}
