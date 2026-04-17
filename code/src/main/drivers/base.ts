/**
 * DB 드라이버 공통 인터페이스.
 * 02-기술_아키텍처.md §6.1 참고.
 */

export interface Column {
  name: string;
  type: string;
  nullable: boolean;
  defaultValue: string | null;
  isPrimaryKey: boolean;
}

export interface Table {
  name: string;
  schema?: string;
}

export interface QueryResult {
  rows: Record<string, unknown>[];
  fields: string[];
  affectedRows?: number;
  executionTimeMs: number;
}

export interface DbDriverConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export interface IDbDriver {
  readonly type: string;
  connect(config: DbDriverConfig): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<QueryResult>;
  getTables(): Promise<Table[]>;
  getColumns(tableName: string): Promise<Column[]>;
  testConnection(): Promise<{ ok: boolean; serverVersion?: string; latencyMs: number; error?: string }>;
  close(): Promise<void>;
}
