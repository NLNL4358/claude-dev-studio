/**
 * Main ↔ Renderer 간 공유 타입 정의.
 * 02-기술_아키텍처.md §4 데이터 모델과 일치.
 */

export type AppChannel =
  | 'app:get-version'
  | 'project:list'
  | 'project:create'
  | 'project:update'
  | 'project:delete'
  | 'connection:list'
  | 'connection:create'
  | 'connection:update'
  | 'connection:delete';

export interface AppInfo {
  version: string;
}

// ── Project ────────────────────────────────────────────

export interface Project {
  id: string;
  name: string;
  description: string | null;
  codePathFrontend: string | null;
  codePathBackend: string | null;
  defaultWebUrl: string | null;
  metadataJson: string | null;
  createdAt: number;
  updatedAt: number;
}

export type ProjectCreateInput = Omit<Project, 'id' | 'createdAt' | 'updatedAt'>;
export type ProjectUpdateInput = Partial<Omit<Project, 'id' | 'createdAt'>>;

// ── DB Connection ──────────────────────────────────────

export type DbType = 'mysql' | 'mariadb' | 'postgresql' | 'oracle';
export type DbEnvironment = 'dev' | 'stage' | 'prod';
export type DbAccessMode = 'readonly' | 'readwrite';

export interface DbConnection {
  id: string;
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
  createdAt: number;
}

export type DbConnectionCreateInput = Omit<DbConnection, 'id' | 'keytarKey' | 'createdAt'> & {
  password: string; // 입력 시 평문, 저장 시 keytar로 이동
};

// ── Claude Session / Message ───────────────────────────

export interface ClaudeSession {
  id: string;
  projectId: string;
  title: string | null;
  createdAt: number;
  lastActiveAt: number;
}

export type ClaudeMessageRole = 'user' | 'assistant' | 'system';

export interface ClaudeMessage {
  id: string;
  sessionId: string;
  role: ClaudeMessageRole;
  content: string;
  createdAt: number;
}

// ── Claude Query History (L2 차별화) ───────────────────

export type QueryStatus = 'success' | 'failure';

export interface QueryHistoryEntry {
  id: string;
  connectionId: string;
  sessionId: string | null;
  queryText: string;
  intent: string | null;
  affectedRows: number | null;
  durationMs: number | null;
  status: QueryStatus;
  errorMessage: string | null;
  executedAt: number;
}

// ── MCP ────────────────────────────────────────────────

export type McpScope = 'global' | 'project';
export type McpStatus = 'not_installed' | 'installed' | 'running' | 'error';

export interface McpServer {
  id: string;
  projectId: string | null;
  name: string;
  packageName: string;
  scope: McpScope;
  status: McpStatus;
  lastCheckAt: number | null;
}
