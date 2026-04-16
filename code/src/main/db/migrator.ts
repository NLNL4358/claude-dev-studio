import Database from 'better-sqlite3';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 마이그레이션 러너.
 * migrations/ 아래의 NNN-*.sql 파일을 순서대로 실행.
 * app_settings('schema_version') 에 마지막 적용 버전 기록.
 */

const SCHEMA_VERSION_KEY = 'schema_version';

function ensureSettingsTable(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`);
}

function getCurrentVersion(db: Database.Database): number {
  ensureSettingsTable(db);
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(SCHEMA_VERSION_KEY) as { value: string } | undefined;
  return row ? parseInt(row.value, 10) : 0;
}

function setVersion(db: Database.Database, version: number): void {
  db.prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(SCHEMA_VERSION_KEY, String(version));
}

export interface MigrationFile {
  version: number;
  name: string;
  sql: string;
}

export function discoverMigrations(migrationsDir: string): MigrationFile[] {
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'));
  const migrations: MigrationFile[] = [];
  for (const filename of files) {
    const match = filename.match(/^(\d+)[_-](.+)\.sql$/);
    if (!match) continue;
    const version = parseInt(match[1]!, 10);
    migrations.push({
      version,
      name: match[2]!,
      sql: readFileSync(join(migrationsDir, filename), 'utf-8')
    });
  }
  return migrations.sort((a, b) => a.version - b.version);
}

export interface MigrateResult {
  appliedCount: number;
  fromVersion: number;
  toVersion: number;
}

export function runMigrations(db: Database.Database, migrationsDir: string): MigrateResult {
  const migrations = discoverMigrations(migrationsDir);
  const fromVersion = getCurrentVersion(db);

  const pending = migrations.filter((m) => m.version > fromVersion);

  if (pending.length === 0) {
    return { appliedCount: 0, fromVersion, toVersion: fromVersion };
  }

  const apply = db.transaction((migs: MigrationFile[]) => {
    for (const m of migs) {
      db.exec(m.sql);
      setVersion(db, m.version);
    }
  });

  apply(pending);

  const toVersion = pending[pending.length - 1]!.version;
  return { appliedCount: pending.length, fromVersion, toVersion };
}
