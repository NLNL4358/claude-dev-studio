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

// ── Log Viewer (Phase 25-A, FR-9) ──────────────────────

/**
 * 첫 버전(25-A)은 'local_file'만 구현. 나머지는 모달 셀렉트에서 disabled 옵션으로
 * 미리 노출하되 저장 시 거부 (UX: "곧 지원" 라벨로 사용자 기대 관리).
 */
export type LogSourceType =
  | 'local_file'
  | 'ssh_tail'
  | 'http_loki'
  | 'http_kibana'
  | 'docker'
  | 'k8s'
  | 'win_eventlog';

/** SSH 인증 방식 (Phase 25-B) */
export type SshAuthMethod = 'password' | 'key';

export interface LogSource {
  id: string;
  projectId: string;
  alias: string;
  sourceType: LogSourceType;
  // ── 폴더 모델 (Phase 25-B-folder, 신규) ──
  /** local_file일 때 폴더 절대 경로 */
  folderPath: string | null;
  /** ssh_tail일 때 원격 폴더 경로 */
  remoteFolderPath: string | null;
  /** 콤마 분리 glob (예: '*.log,*.txt'). 빈 = 모든 파일 */
  filePattern: string;
  // ── 옛 단일 파일 모델 (deprecated, 호환 유지) ──
  /** @deprecated 폴더 모델 사용. v2에서 drop 예정. */
  filePath: string | null;
  /** @deprecated 폴더 모델 사용. v2에서 drop 예정. */
  remoteFilePath: string | null;
  // ── 공통 ──
  encoding: string;
  description: string | null;
  // ── SSH (sourceType='ssh_tail' 일 때) ──
  sshHost: string | null;
  sshPort: number | null;
  sshUser: string | null;
  sshAuthMethod: SshAuthMethod | null;
  /** 키 인증 시 키 파일 절대 경로 */
  sshKeyPath: string | null;
  createdAt: number;
}

/** 폴더 안 파일 메타 (좌측 트리 + Claude log_list_files 응답) */
export interface LogFile {
  /** 파일명 (경로 X) */
  name: string;
  /** bytes */
  size: number;
  /** 마지막 수정 시각 (epoch ms) */
  mtimeMs: number;
}

/**
 * 생성 시 비밀번호/passphrase는 별도 입력 (keytar 저장).
 * sshPassword 필드는 LogSource에는 안 들어가고 input일 때만.
 */
export type LogSourceCreateInput = Omit<LogSource, 'id' | 'createdAt'> & {
  /** SSH 비번 또는 키 passphrase — 빈 문자열이면 저장 안 함 */
  sshPassword?: string;
};
export type LogSourceUpdateInput = Partial<
  Omit<LogSource, 'id' | 'projectId' | 'createdAt'>
> & {
  sshPassword?: string;
};

/** 자동 감지된 레벨 (감지 실패 시 null) */
export type LogLevel = 'TRACE' | 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

export interface LogEntry {
  /** 본 앱이 매기는 단조 증가 시퀀스 (소스 lifetime 내) */
  seq: number;
  /** 라인 원본 (멀티라인 병합 후) */
  line: string;
  /** 본 앱이 받은 시각 (epoch ms) */
  receivedAt: number;
  /** 라인에서 추출한 ISO 타임스탬프 */
  parsedTs?: string;
  /** 자동 감지된 레벨 */
  level?: LogLevel | null;
}

/** 자동 감지된 라인 패턴 — 모달 [연결 테스트] 결과 표시용 */
export interface LogPatternHints {
  timestampPattern?: 'iso' | 'tomcat' | 'syslog' | 'nginx';
  levelPattern?: 'bracket' | 'colon' | 'kv';
  multilineDetected: boolean;
}

/** 모달 [연결 테스트] IPC 응답 */
export interface LogTestResult {
  ok: boolean;
  error?: string;
  fileSize?: number;
  /** 마지막 5줄 (raw, 멀티라인 병합 전) — 가장 최근 mtime 파일 기준 */
  preview?: string[];
  detected?: LogPatternHints;
  /** preview 첫 줄 파싱 예시 */
  sampleParsed?: LogEntry;
  // ── 폴더 모델 (Phase 25-B-folder) ──
  /** 폴더 안 파일 목록 (filePattern 적용 후, mtime 내림차순). 폴더 테스트 시 채워짐. */
  files?: LogFile[];
  /** preview/sampleParsed가 어느 파일에서 나왔는지 (가장 최근 mtime 파일명) */
  previewFile?: string;
}

/**
 * 로그 파일 통합 분석 결과 (Phase 27 — log_analyze 도구).
 *
 * 22GB 같은 대용량 파일도 raw 라인을 Claude한테 안 넘기고 집계만 넘겨서
 * 토큰 비용을 파일 크기와 무관하게 만들기 위함. Datadog/Splunk 패턴.
 *
 * raw 라인은 sampleStackTrace에 group당 ~5줄만 포함 (전체 응답 50KB 이내 보장).
 */
export interface LogErrorGroup {
  /** 에러 시그니처 (Exception 클래스명 + 첫 stack frame) */
  signature: string;
  /** 발생 횟수 */
  count: number;
  /** 첫/마지막 발생 시각 (ISO, 감지 실패 시 null) */
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  /** 대표 라인 1개 + stack trace 첫 5줄 */
  sampleStackTrace: string[];
}

export interface LogHistogramBucket {
  /** 1시간 버킷 시작 시각 (ISO) */
  bucket: string;
  ERROR: number;
  WARN: number;
  INFO: number;
  DEBUG: number;
}

export interface LogAnalyzeResult {
  fileName: string;
  fileSize: number;
  /** 분석한 라인 수 (멀티라인 병합 전 raw 라인) */
  linesScanned: number;
  /** 분석 소요 시간 (ms) */
  scanDurationMs: number;
  /** 파싱된 첫/마지막 타임스탬프 (감지 실패 시 null) */
  timeRange: { first: string | null; last: string | null };
  /** 레벨별 총 카운트 */
  levelCounts: { ERROR: number; WARN: number; INFO: number; DEBUG: number; OTHER: number };
  /** 1시간 버킷 시간 히스토그램 (시각 오름차순, 최대 48개) */
  histogram: LogHistogramBucket[];
  /** ERROR 그룹 (count 내림차순, 최대 10개) */
  errorGroups: LogErrorGroup[];
  /** WARN 그룹 (count 내림차순, 최대 5개) */
  warnGroups: LogErrorGroup[];
  /** 분석 메모 (truncated 여부, 한계 도달 등) */
  notes: string[];
}
