/**
 * 로컬 폴더의 파일 목록 변경 감지 watcher (Phase 25-B-folder).
 *
 * 동작:
 * - start() 시 fs.watch(folder, { recursive: false }) 등록 + 5초 polling fallback
 * - 변경 감지 시 readdir + stat → LogFile[] 생성
 * - 마지막 스냅샷과 비교: 새 파일이 추가/수정/삭제되면 'files' emit
 * - filePattern 매칭(콤마 분리 glob)과 숨김 파일 제외는 여기서 적용
 *
 * 사용처: logService.subscribeFolder — 좌측 파일 목록 라이브 갱신.
 *
 * 비범위(v2):
 * - 서브폴더 재귀
 * - inotify/추가 native watcher
 */

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import type { LogFile } from '@shared/types';
import { buildFilePatternMatcher, isHiddenName } from './filePattern';

export interface FolderWatcherEvents {
  files: (files: LogFile[]) => void;
  error: (err: Error) => void;
}

export declare interface FolderWatcher {
  on<K extends keyof FolderWatcherEvents>(event: K, listener: FolderWatcherEvents[K]): this;
  emit<K extends keyof FolderWatcherEvents>(
    event: K,
    ...args: Parameters<FolderWatcherEvents[K]>
  ): boolean;
}

const POLL_INTERVAL_MS = 5000;

export class FolderWatcher extends EventEmitter {
  private watcher: fs.FSWatcher | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private match: (name: string) => boolean;
  private lastSnapshot = new Map<string, { size: number; mtimeMs: number }>();
  private isScanning = false;
  private rescanQueued = false;

  constructor(
    private readonly folderPath: string,
    filePattern: string
  ) {
    super();
    this.match = buildFilePatternMatcher(filePattern);
  }

  async start(): Promise<LogFile[]> {
    if (this.watcher) return this.snapshotToFiles();
    if (!fs.existsSync(this.folderPath)) {
      throw new Error(`폴더를 찾을 수 없습니다: ${this.folderPath}`);
    }
    try {
      this.watcher = fs.watch(this.folderPath, { persistent: true }, () => {
        void this.scan();
      });
    } catch (err) {
      this.emit('error', err as Error);
    }
    this.pollTimer = setInterval(() => {
      void this.scan();
    }, POLL_INTERVAL_MS);
    return this.scan();
  }

  stop(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  /** 단발 스캔 — 외부에서도 사용 (listFiles). emit 결과와 동일 LogFile[] 반환. */
  async scan(): Promise<LogFile[]> {
    if (this.isScanning) {
      this.rescanQueued = true;
      return this.snapshotToFiles();
    }
    this.isScanning = true;
    const wasFirstScan = this.lastSnapshot.size === 0;
    try {
      const names = await fsp.readdir(this.folderPath);
      const next = new Map<string, { size: number; mtimeMs: number }>();
      for (const name of names) {
        if (isHiddenName(name)) continue;
        if (!this.match(name)) continue;
        try {
          const st = await fsp.stat(path.join(this.folderPath, name));
          if (!st.isFile()) continue;
          next.set(name, { size: st.size, mtimeMs: st.mtimeMs });
        } catch {
          /* 잠깐 사라진 파일 무시 */
        }
      }
      const changed = wasFirstScan || !mapsEqual(this.lastSnapshot, next);
      this.lastSnapshot = next;
      const files = this.snapshotToFiles();
      if (changed) this.emit('files', files);
      return files;
    } catch (err) {
      this.emit('error', err as Error);
      return this.snapshotToFiles();
    } finally {
      this.isScanning = false;
      if (this.rescanQueued) {
        this.rescanQueued = false;
        void this.scan();
      }
    }
  }

  private snapshotToFiles(): LogFile[] {
    return [...this.lastSnapshot.entries()]
      .map(([name, meta]) => ({ name, size: meta.size, mtimeMs: meta.mtimeMs }))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  }
}

function mapsEqual(
  a: Map<string, { size: number; mtimeMs: number }>,
  b: Map<string, { size: number; mtimeMs: number }>
): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (!w || w.size !== v.size || w.mtimeMs !== v.mtimeMs) return false;
  }
  return true;
}
