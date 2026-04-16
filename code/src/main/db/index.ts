import Database from 'better-sqlite3';
import { join, dirname } from 'node:path';
import { mkdirSync, existsSync } from 'node:fs';
import { runMigrations } from './migrator';

/**
 * SQLite 데이터베이스 초기화 및 전역 인스턴스 관리.
 *
 * - Electron 런타임: app.getPath('userData')/data.db (main에서 resolveUserDataPath 전달 필요)
 * - 테스트: createDatabase({ path: ':memory:', migrationsDir }) 형태로 직접 지정
 */

let dbInstance: Database.Database | null = null;

function resolveMigrationsDir(): string {
  // 개발: src/main/db/migrations
  // 번들 후: electron-vite가 리소스로 배치한 경로 (추후 electron-builder 설정)
  const candidates = [
    join(process.cwd(), 'src', 'main', 'db', 'migrations'),
    join(process.cwd(), 'out', 'main', 'migrations')
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(
    'Migrations directory not found. Tried: ' + candidates.join(', ')
  );
}

export interface CreateDatabaseOptions {
  /** 파일 경로. ':memory:' 지정 시 인메모리. */
  path: string;
  /** 마이그레이션 폴더 경로 (기본: 자동 판별) */
  migrationsDir?: string;
  /** 외래키 강제 활성화. 기본 true. */
  enableForeignKeys?: boolean;
}

/**
 * 새 DB 인스턴스 생성 (테스트나 멀티 DB 케이스).
 */
export function createDatabase(options: CreateDatabaseOptions): Database.Database {
  const { path } = options;
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new Database(path);
  if (options.enableForeignKeys !== false) {
    db.pragma('foreign_keys = ON');
  }
  if (path !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }

  const migrationsDir = options.migrationsDir ?? resolveMigrationsDir();
  runMigrations(db, migrationsDir);
  return db;
}

/**
 * 싱글톤 DB 인스턴스 획득. 최초 호출 시 초기화.
 * main 프로세스에서만 사용. userData 경로는 호출자가 전달.
 */
export function initDatabase(dbPath: string, migrationsDir?: string): Database.Database {
  if (dbInstance) return dbInstance;
  dbInstance = createDatabase({ path: dbPath, migrationsDir });
  return dbInstance;
}

export function getDatabase(): Database.Database {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
