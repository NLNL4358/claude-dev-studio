import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type {
  DbAccessMode,
  DbConnection,
  DbEnvironment,
  DbType
} from '@shared/types';

interface ConnectionRow {
  id: string;
  project_id: string;
  alias: string;
  db_type: string;
  host: string;
  port: number;
  username: string;
  database_name: string;
  environment: string;
  access_mode: string;
  keytar_key: string;
  created_at: number;
}

function rowToConnection(row: ConnectionRow): DbConnection {
  return {
    id: row.id,
    projectId: row.project_id,
    alias: row.alias,
    dbType: row.db_type as DbType,
    host: row.host,
    port: row.port,
    username: row.username,
    databaseName: row.database_name,
    environment: row.environment as DbEnvironment,
    accessMode: row.access_mode as DbAccessMode,
    keytarKey: row.keytar_key,
    createdAt: row.created_at
  };
}

export interface ConnectionCreateParams {
  projectId: string;
  alias: string;
  dbType: DbType;
  host: string;
  port: number;
  username: string;
  databaseName: string;
  environment: DbEnvironment;
  accessMode: DbAccessMode;
  keytarKey: string;
}

export class ConnectionRepo {
  constructor(private db: Database.Database) {}

  create(input: ConnectionCreateParams): DbConnection {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO db_connections (
          id, project_id, alias, db_type, host, port, username, database_name,
          environment, access_mode, keytar_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.projectId,
        input.alias,
        input.dbType,
        input.host,
        input.port,
        input.username,
        input.databaseName,
        input.environment,
        input.accessMode,
        input.keytarKey,
        Date.now()
      );
    return this.findById(id)!;
  }

  findById(id: string): DbConnection | null {
    const row = this.db.prepare('SELECT * FROM db_connections WHERE id = ?').get(id) as
      | ConnectionRow
      | undefined;
    return row ? rowToConnection(row) : null;
  }

  listByProject(projectId: string): DbConnection[] {
    const rows = this.db
      .prepare('SELECT * FROM db_connections WHERE project_id = ? ORDER BY created_at ASC')
      .all(projectId) as ConnectionRow[];
    return rows.map(rowToConnection);
  }

  update(id: string, patch: Partial<ConnectionCreateParams>): DbConnection | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const merged = { ...existing, ...patch } as DbConnection;
    this.db
      .prepare(
        `UPDATE db_connections SET
          alias = ?, db_type = ?, host = ?, port = ?, username = ?, database_name = ?,
          environment = ?, access_mode = ?, keytar_key = ?
         WHERE id = ?`
      )
      .run(
        merged.alias,
        merged.dbType,
        merged.host,
        merged.port,
        merged.username,
        merged.databaseName,
        merged.environment,
        merged.accessMode,
        merged.keytarKey,
        id
      );
    return this.findById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM db_connections WHERE id = ?').run(id);
    return result.changes > 0;
  }
}
