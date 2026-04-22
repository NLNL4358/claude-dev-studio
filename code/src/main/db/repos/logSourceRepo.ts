import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { LogSource, LogSourceType } from '@shared/types';

interface LogSourceRow {
  id: string;
  project_id: string;
  alias: string;
  source_type: string;
  file_path: string | null;
  encoding: string;
  description: string | null;
  created_at: number;
}

function rowToLogSource(row: LogSourceRow): LogSource {
  return {
    id: row.id,
    projectId: row.project_id,
    alias: row.alias,
    sourceType: row.source_type as LogSourceType,
    filePath: row.file_path,
    encoding: row.encoding,
    description: row.description,
    createdAt: row.created_at
  };
}

export interface LogSourceCreateParams {
  projectId: string;
  alias: string;
  sourceType: LogSourceType;
  filePath: string | null;
  encoding: string;
  description: string | null;
}

export class LogSourceRepo {
  constructor(private db: Database.Database) {}

  create(input: LogSourceCreateParams): LogSource {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO log_sources (
          id, project_id, alias, source_type, file_path, encoding, description, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.projectId,
        input.alias,
        input.sourceType,
        input.filePath,
        input.encoding,
        input.description,
        Date.now()
      );
    return this.findById(id)!;
  }

  findById(id: string): LogSource | null {
    const row = this.db
      .prepare('SELECT * FROM log_sources WHERE id = ?')
      .get(id) as LogSourceRow | undefined;
    return row ? rowToLogSource(row) : null;
  }

  findByAlias(projectId: string, alias: string): LogSource | null {
    const row = this.db
      .prepare('SELECT * FROM log_sources WHERE project_id = ? AND alias = ?')
      .get(projectId, alias) as LogSourceRow | undefined;
    return row ? rowToLogSource(row) : null;
  }

  listByProject(projectId: string): LogSource[] {
    const rows = this.db
      .prepare('SELECT * FROM log_sources WHERE project_id = ? ORDER BY created_at ASC')
      .all(projectId) as LogSourceRow[];
    return rows.map(rowToLogSource);
  }

  update(id: string, patch: Partial<LogSourceCreateParams>): LogSource | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const merged = { ...existing, ...patch } as LogSource;
    this.db
      .prepare(
        `UPDATE log_sources SET
          alias = ?, source_type = ?, file_path = ?, encoding = ?, description = ?
         WHERE id = ?`
      )
      .run(
        merged.alias,
        merged.sourceType,
        merged.filePath,
        merged.encoding,
        merged.description,
        id
      );
    return this.findById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM log_sources WHERE id = ?').run(id);
    return result.changes > 0;
  }
}
