import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { ClaudeMessage, ClaudeMessageRole, ClaudeSession } from '@shared/types';

interface SessionRow {
  id: string;
  project_id: string;
  title: string | null;
  created_at: number;
  last_active_at: number;
}

interface MessageRow {
  id: string;
  session_id: string;
  role: string;
  content: string;
  created_at: number;
}

function rowToSession(row: SessionRow): ClaudeSession {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at
  };
}

function rowToMessage(row: MessageRow): ClaudeMessage {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role as ClaudeMessageRole,
    content: row.content,
    createdAt: row.created_at
  };
}

export class SessionRepo {
  constructor(private db: Database.Database) {}

  createSession(projectId: string, title: string | null = null): ClaudeSession {
    const id = randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO claude_sessions (id, project_id, title, created_at, last_active_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, projectId, title, now, now);
    return {
      id,
      projectId,
      title,
      createdAt: now,
      lastActiveAt: now
    };
  }

  /**
   * Phase 18: ChatPanel은 `session-${projectId}` 패턴의 고정 sessionId를 사용한다.
   * 메시지 INSERT 전에 동일 ID의 session row가 존재하는지 보장 (FK 제약).
   */
  ensureSession(sessionId: string, projectId: string, title: string | null = null): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO claude_sessions
           (id, project_id, title, created_at, last_active_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(sessionId, projectId, title, now, now);
  }

  /** 메시지 전체 삭제 (사용자 "대화 초기화" UX) */
  clearMessages(sessionId: string): number {
    return this.db
      .prepare('DELETE FROM claude_messages WHERE session_id = ?')
      .run(sessionId).changes;
  }

  findSession(id: string): ClaudeSession | null {
    const row = this.db
      .prepare('SELECT * FROM claude_sessions WHERE id = ?')
      .get(id) as SessionRow | undefined;
    return row ? rowToSession(row) : null;
  }

  listSessions(projectId: string): ClaudeSession[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM claude_sessions WHERE project_id = ? ORDER BY last_active_at DESC'
      )
      .all(projectId) as SessionRow[];
    return rows.map(rowToSession);
  }

  updateSessionTitle(id: string, title: string): boolean {
    const result = this.db
      .prepare('UPDATE claude_sessions SET title = ? WHERE id = ?')
      .run(title, id);
    return result.changes > 0;
  }

  touchSession(id: string): void {
    this.db
      .prepare('UPDATE claude_sessions SET last_active_at = ? WHERE id = ?')
      .run(Date.now(), id);
  }

  deleteSession(id: string): boolean {
    const result = this.db.prepare('DELETE FROM claude_sessions WHERE id = ?').run(id);
    return result.changes > 0;
  }

  appendMessage(
    sessionId: string,
    role: ClaudeMessageRole,
    content: string
  ): ClaudeMessage {
    const id = randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO claude_messages (id, session_id, role, content, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, sessionId, role, content, now);
    this.touchSession(sessionId);
    return { id, sessionId, role, content, createdAt: now };
  }

  listMessages(sessionId: string): ClaudeMessage[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM claude_messages WHERE session_id = ? ORDER BY created_at ASC'
      )
      .all(sessionId) as MessageRow[];
    return rows.map(rowToMessage);
  }
}
