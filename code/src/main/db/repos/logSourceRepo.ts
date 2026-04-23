import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { LogSource, LogSourceType, SshAuthMethod } from '@shared/types';

interface LogSourceRow {
  id: string;
  project_id: string;
  alias: string;
  source_type: string;
  file_path: string | null;
  encoding: string;
  description: string | null;
  ssh_host: string | null;
  ssh_port: number | null;
  ssh_user: string | null;
  ssh_auth_method: string | null;
  ssh_key_path: string | null;
  remote_file_path: string | null;
  folder_path: string | null;
  remote_folder_path: string | null;
  file_pattern: string;
  created_at: number;
}

function rowToLogSource(row: LogSourceRow): LogSource {
  return {
    id: row.id,
    projectId: row.project_id,
    alias: row.alias,
    sourceType: row.source_type as LogSourceType,
    folderPath: row.folder_path,
    remoteFolderPath: row.remote_folder_path,
    filePattern: row.file_pattern ?? '',
    filePath: row.file_path,
    remoteFilePath: row.remote_file_path,
    encoding: row.encoding,
    description: row.description,
    sshHost: row.ssh_host,
    sshPort: row.ssh_port,
    sshUser: row.ssh_user,
    sshAuthMethod: row.ssh_auth_method as SshAuthMethod | null,
    sshKeyPath: row.ssh_key_path,
    createdAt: row.created_at
  };
}

export interface LogSourceCreateParams {
  projectId: string;
  alias: string;
  sourceType: LogSourceType;
  folderPath?: string | null;
  remoteFolderPath?: string | null;
  filePattern?: string;
  filePath?: string | null;
  encoding: string;
  description: string | null;
  sshHost?: string | null;
  sshPort?: number | null;
  sshUser?: string | null;
  sshAuthMethod?: SshAuthMethod | null;
  sshKeyPath?: string | null;
  remoteFilePath?: string | null;
}

export class LogSourceRepo {
  constructor(private db: Database.Database) {}

  create(input: LogSourceCreateParams): LogSource {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO log_sources (
          id, project_id, alias, source_type, file_path, encoding, description,
          ssh_host, ssh_port, ssh_user, ssh_auth_method, ssh_key_path, remote_file_path,
          folder_path, remote_folder_path, file_pattern,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.projectId,
        input.alias,
        input.sourceType,
        input.filePath ?? null,
        input.encoding,
        input.description,
        input.sshHost ?? null,
        input.sshPort ?? null,
        input.sshUser ?? null,
        input.sshAuthMethod ?? null,
        input.sshKeyPath ?? null,
        input.remoteFilePath ?? null,
        input.folderPath ?? null,
        input.remoteFolderPath ?? null,
        input.filePattern ?? '',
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
          alias = ?, source_type = ?, file_path = ?, encoding = ?, description = ?,
          ssh_host = ?, ssh_port = ?, ssh_user = ?, ssh_auth_method = ?,
          ssh_key_path = ?, remote_file_path = ?,
          folder_path = ?, remote_folder_path = ?, file_pattern = ?
         WHERE id = ?`
      )
      .run(
        merged.alias,
        merged.sourceType,
        merged.filePath,
        merged.encoding,
        merged.description,
        merged.sshHost,
        merged.sshPort,
        merged.sshUser,
        merged.sshAuthMethod,
        merged.sshKeyPath,
        merged.remoteFilePath,
        merged.folderPath,
        merged.remoteFolderPath,
        merged.filePattern ?? '',
        id
      );
    return this.findById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM log_sources WHERE id = ?').run(id);
    return result.changes > 0;
  }
}
