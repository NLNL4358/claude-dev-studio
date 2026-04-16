import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { QueryHistoryEntry, QueryStatus } from '@shared/types';

interface HistoryRow {
  id: string;
  connection_id: string;
  session_id: string | null;
  query_text: string;
  intent: string | null;
  affected_rows: number | null;
  duration_ms: number | null;
  status: string;
  error_message: string | null;
  executed_at: number;
}

function rowToEntry(row: HistoryRow): QueryHistoryEntry {
  return {
    id: row.id,
    connectionId: row.connection_id,
    sessionId: row.session_id,
    queryText: row.query_text,
    intent: row.intent,
    affectedRows: row.affected_rows,
    durationMs: row.duration_ms,
    status: row.status as QueryStatus,
    errorMessage: row.error_message,
    executedAt: row.executed_at
  };
}

export interface HistoryRecordInput {
  connectionId: string;
  sessionId?: string | null;
  queryText: string;
  intent?: string | null;
  affectedRows?: number | null;
  durationMs?: number | null;
  status: QueryStatus;
  errorMessage?: string | null;
}

export interface HistoryListFilter {
  connectionId?: string;
  sessionId?: string;
  status?: QueryStatus;
  sinceMs?: number;
  untilMs?: number;
  limit?: number;
  offset?: number;
}

export class QueryHistoryRepo {
  constructor(private db: Database.Database) {}

  record(input: HistoryRecordInput): QueryHistoryEntry {
    const id = randomUUID();
    const executedAt = Date.now();
    this.db
      .prepare(
        `INSERT INTO claude_query_history
         (id, connection_id, session_id, query_text, intent, affected_rows, duration_ms, status, error_message, executed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.connectionId,
        input.sessionId ?? null,
        input.queryText,
        input.intent ?? null,
        input.affectedRows ?? null,
        input.durationMs ?? null,
        input.status,
        input.errorMessage ?? null,
        executedAt
      );
    return {
      id,
      connectionId: input.connectionId,
      sessionId: input.sessionId ?? null,
      queryText: input.queryText,
      intent: input.intent ?? null,
      affectedRows: input.affectedRows ?? null,
      durationMs: input.durationMs ?? null,
      status: input.status,
      errorMessage: input.errorMessage ?? null,
      executedAt
    };
  }

  list(filter: HistoryListFilter = {}): QueryHistoryEntry[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (filter.connectionId) {
      clauses.push('connection_id = ?');
      params.push(filter.connectionId);
    }
    if (filter.sessionId) {
      clauses.push('session_id = ?');
      params.push(filter.sessionId);
    }
    if (filter.status) {
      clauses.push('status = ?');
      params.push(filter.status);
    }
    if (filter.sinceMs !== undefined) {
      clauses.push('executed_at >= ?');
      params.push(filter.sinceMs);
    }
    if (filter.untilMs !== undefined) {
      clauses.push('executed_at <= ?');
      params.push(filter.untilMs);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = filter.limit ?? 100;
    const offset = filter.offset ?? 0;

    const rows = this.db
      .prepare(
        `SELECT * FROM claude_query_history ${where} ORDER BY executed_at DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as HistoryRow[];
    return rows.map(rowToEntry);
  }
}
