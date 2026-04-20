import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

/**
 * Claude Code CLI 자동 설치 (FR-10.2).
 *
 * `npm install -g @anthropic-ai/claude-code` 를 spawn 하고
 * stdout/stderr를 실시간 이벤트로 발행한다.
 *
 * 사전 조건: 시스템에 npm이 있어야 함. (없으면 별도 안내)
 */

export type InstallEventName = 'log' | 'done' | 'error';

export class ClaudeInstaller extends EventEmitter {
  private running = false;

  /** 진행 중인 설치가 있는지 */
  get isRunning(): boolean {
    return this.running;
  }

  /**
   * 설치 시작. 한 번에 하나의 설치만 허용.
   */
  start(packageName = '@anthropic-ai/claude-code'): void {
    if (this.running) {
      this.emit('error', new Error('이미 설치가 진행 중입니다.'));
      return;
    }

    this.running = true;
    this.emit('log', `npm install -g ${packageName} 시작...`);

    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const proc = spawn(npmCmd, ['install', '-g', packageName], {
      windowsHide: true,
      shell: true
    });

    proc.stdout.on('data', (chunk: Buffer) => {
      this.emit('log', chunk.toString('utf-8'));
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      this.emit('log', chunk.toString('utf-8'));
    });

    proc.on('error', (err) => {
      this.running = false;
      this.emit('error', err);
    });

    proc.on('exit', (code) => {
      this.running = false;
      if (code === 0) {
        this.emit('done', { ok: true, code });
      } else {
        this.emit('done', {
          ok: false,
          code,
          message: `설치가 비정상 종료됐습니다 (exit code ${code}).`
        });
      }
    });
  }
}

/** 모듈 레벨 싱글턴 — 동시 설치 방지 */
export const claudeInstaller = new ClaudeInstaller();
