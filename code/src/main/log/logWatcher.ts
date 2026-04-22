/**
 * 단일 로컬 파일을 fs.watch로 tail하는 EventEmitter (Phase 25-A).
 *
 * 동작:
 * - start() 시 현재 파일 size 기록 + watcher 등록
 * - 변경 이벤트마다 (size 증가) 새 부분만 createReadStream(start: lastSize) + readline
 * - truncate (현재 size < lastSize) → 재초기화 (lastSize=0)
 * - 라인마다 patternDetector로 ts/level 추출 → emit('entry', LogEntry)
 * - 멀티라인 병합: continuation이면 직전 entry에 concat (pendingEntry 보관 후 다음 라인이 새 entry이면 flush)
 *
 * 비범위 (v2):
 * - 파일 rename/rotation 자동 재구독
 * - 네트워크 드라이브 (fs.watch 한계)
 */

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import readline from 'node:readline';
import type { LogEntry } from '@shared/types';
import { detectLevel, detectTimestamp, isContinuationLine } from './patternDetector';

export interface LogWatcherEvents {
  entry: (entry: LogEntry) => void;
  error: (err: Error) => void;
  truncated: () => void;
}

export declare interface LogWatcher {
  on<K extends keyof LogWatcherEvents>(event: K, listener: LogWatcherEvents[K]): this;
  emit<K extends keyof LogWatcherEvents>(
    event: K,
    ...args: Parameters<LogWatcherEvents[K]>
  ): boolean;
}

export class LogWatcher extends EventEmitter {
  private watcher: fs.FSWatcher | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private lastSize = 0;
  private seq = 0;
  private pendingEntry: LogEntry | null = null;
  private isReading = false;
  private rereadQueued = false;

  constructor(
    private readonly filePath: string,
    private readonly encoding: BufferEncoding = 'utf-8',
    startSeq = 0
  ) {
    super();
    this.seq = startSeq;
  }

  start(): void {
    if (this.watcher) return;
    if (!fs.existsSync(this.filePath)) {
      this.emit('error', new Error(`파일을 찾을 수 없음: ${this.filePath}`));
      return;
    }
    try {
      this.lastSize = fs.statSync(this.filePath).size;
    } catch (err) {
      this.emit('error', err as Error);
      return;
    }
    try {
      this.watcher = fs.watch(this.filePath, { persistent: true }, () => {
        void this.onChange();
      });
    } catch (err) {
      this.emit('error', err as Error);
    }
    // Polling fallback: fs.watch는 메모장의 rename 패턴이나 일부 네트워크 드라이브에서
    // 누락될 수 있으므로 5초마다 stat로 size 변화를 추가 검증.
    this.pollTimer = setInterval(() => {
      void this.onChange();
    }, 5000);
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
    // 마지막에 pending이 있으면 flush
    this.flushPending();
  }

  private async onChange(): Promise<void> {
    // 동시 read 방지
    if (this.isReading) {
      this.rereadQueued = true;
      return;
    }
    this.isReading = true;
    try {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(this.filePath);
      } catch {
        return; // 파일 삭제됐을 수 있음
      }
      const newSize = stat.size;

      if (newSize < this.lastSize) {
        // truncate
        this.lastSize = 0;
        this.emit('truncated');
      }

      if (newSize > this.lastSize) {
        await this.readNewLines(this.lastSize, newSize);
        this.lastSize = newSize;
      }
    } finally {
      this.isReading = false;
      if (this.rereadQueued) {
        this.rereadQueued = false;
        void this.onChange();
      }
    }
  }

  private readNewLines(start: number, end: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const stream = fs.createReadStream(this.filePath, {
        start,
        end: Math.max(start, end - 1),
        encoding: this.encoding
      });
      const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

      rl.on('line', (line) => {
        this.handleLine(line);
      });
      rl.on('close', () => {
        // 이번 readNewLines 끝에 pending이 있으면 flush.
        // (마지막 라인이 화면에 안 뜨던 문제 해결 — 다음 변경 이벤트까지 기다리지 않음)
        // 멀티라인은 한 번의 readNewLines 안에서만 병합 — 실용적으로 OK
        // (톰캣/log4j는 ERROR + 스택트레이스를 한 번에 flush하므로 같은 onChange로 들어옴).
        this.flushPending();
        resolve();
      });
      rl.on('error', (err) => reject(err));
      stream.on('error', (err) => reject(err));
    });
  }

  private handleLine(line: string): void {
    if (isContinuationLine(line) && this.pendingEntry) {
      this.pendingEntry.line += '\n' + line;
      return;
    }
    // 새 entry 시작 — 직전 pending flush
    this.flushPending();
    this.pendingEntry = this.makeEntry(line);
  }

  private makeEntry(line: string): LogEntry {
    const ts = detectTimestamp(line);
    const level = detectLevel(line);
    return {
      seq: ++this.seq,
      line,
      receivedAt: Date.now(),
      parsedTs: ts?.iso,
      level
    };
  }

  private flushPending(): void {
    if (this.pendingEntry) {
      this.emit('entry', this.pendingEntry);
      this.pendingEntry = null;
    }
  }
}
