import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { Project, ProjectCreateInput, ProjectUpdateInput } from '@shared/types';

interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  code_path_frontend: string | null;
  code_path_backend: string | null;
  default_web_url: string | null;
  metadata_json: string | null;
  created_at: number;
  updated_at: number;
}

function rowToProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    codePathFrontend: row.code_path_frontend,
    codePathBackend: row.code_path_backend,
    defaultWebUrl: row.default_web_url,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export class ProjectRepo {
  constructor(private db: Database.Database) {}

  create(input: ProjectCreateInput): Project {
    const now = Date.now();
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO projects (
          id, name, description, code_path_frontend, code_path_backend,
          default_web_url, metadata_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.name,
        input.description,
        input.codePathFrontend,
        input.codePathBackend,
        input.defaultWebUrl,
        input.metadataJson,
        now,
        now
      );
    return this.findById(id)!;
  }

  findById(id: string): Project | null {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as
      | ProjectRow
      | undefined;
    return row ? rowToProject(row) : null;
  }

  list(): Project[] {
    const rows = this.db
      .prepare('SELECT * FROM projects ORDER BY updated_at DESC')
      .all() as ProjectRow[];
    return rows.map(rowToProject);
  }

  update(id: string, patch: ProjectUpdateInput): Project | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const merged: Project = {
      ...existing,
      ...patch,
      updatedAt: Date.now()
    };
    this.db
      .prepare(
        `UPDATE projects SET
          name = ?, description = ?, code_path_frontend = ?, code_path_backend = ?,
          default_web_url = ?, metadata_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        merged.name,
        merged.description,
        merged.codePathFrontend,
        merged.codePathBackend,
        merged.defaultWebUrl,
        merged.metadataJson,
        merged.updatedAt,
        id
      );
    return this.findById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    return result.changes > 0;
  }
}
