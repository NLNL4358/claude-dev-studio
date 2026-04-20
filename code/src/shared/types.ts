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

// 수정 시: projectId/keytarKey/id/createdAt 변경 불가, password는 입력된 경우에만 갱신
export type DbConnectionUpdateInput = Partial<
  Omit<DbConnection, 'id' | 'projectId' | 'keytarKey' | 'createdAt'>
> & {
  password?: string; // 빈 문자열 또는 undefined면 비밀번호 변경 안 함
};

// ── Git (코드 변경 뷰어, FR-11) ──────────────────────

export type GitFileStatus = 'M' | 'A' | 'D' | 'R' | '??';

export interface GitChangedFile {
  path: string;
  status: GitFileStatus;
  oldPath?: string; // 이름 변경(R)일 때 원본 경로
}

export interface GitFileDiff {
  /** 비교 기준 시점의 파일 내용 (없으면 빈 문자열) */
  before: string;
  /** 비교 대상 시점의 파일 내용 (없으면 빈 문자열) */
  after: string;
  /** 비교 기준 시점에 파일이 존재했는지 */
  beforeExists: boolean;
  /** 비교 대상 시점에 파일이 존재하는지 */
  afterExists: boolean;
  /** 바이너리 파일이면 diff 표시 불가 */
  binary: boolean;
}

export interface GitRepoInfo {
  isRepo: boolean;
  /** 사용된 코드 경로 (codePathBackend 우선, 없으면 codePathFrontend) */
  cwd: string | null;
  branch: string | null;
  /** 'main', 'master', 'production' 등 운영 브랜치 여부 */
  isProtected: boolean;
}

// ── Claude CLI 진단 (FR-10.1, ADR-0005) ──

export type ClaudeStatus =
  | 'unknown'
  | 'not_installed'
  | 'installing'
  | 'not_authenticated'
  | 'authenticated'
  | 'installed'
  | 'version_too_low'
  | 'error';

export interface ClaudeStatusInfo {
  status: ClaudeStatus;
  version?: string;
  cliPath?: string;
  authMode?: 'oauth' | 'api-key' | 'unknown';
  error?: string;
  checkedAt: number;
}

export interface ClaudeVerifyAuthResult {
  status: 'authenticated' | 'not_authenticated' | 'error';
  mode?: 'oauth' | 'api-key';
  error?: string;
}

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
