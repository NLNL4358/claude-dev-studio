-- claude-dev-studio 초기 스키마
-- 생성일: 2026-04-16
-- 참조: 02-기술_아키텍처.md §4

-- 프로젝트
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    code_path_frontend TEXT,
    code_path_backend TEXT,
    default_web_url TEXT,
    metadata_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

-- DB 연결 정보 (비밀번호는 keytar 별도 저장)
CREATE TABLE IF NOT EXISTS db_connections (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    alias TEXT NOT NULL,
    db_type TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    username TEXT NOT NULL,
    database_name TEXT NOT NULL,
    environment TEXT NOT NULL DEFAULT 'dev',
    access_mode TEXT NOT NULL DEFAULT 'readwrite',
    keytar_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_db_connections_project_id ON db_connections(project_id);

-- Claude 세션
CREATE TABLE IF NOT EXISTS claude_sessions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    title TEXT,
    created_at INTEGER NOT NULL,
    last_active_at INTEGER NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_claude_sessions_project_id ON claude_sessions(project_id);

-- Claude 메시지
CREATE TABLE IF NOT EXISTS claude_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (session_id) REFERENCES claude_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_claude_messages_session_id ON claude_messages(session_id);

-- Claude가 실행한 쿼리 히스토리 (L2 차별화 기능)
CREATE TABLE IF NOT EXISTS claude_query_history (
    id TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL,
    session_id TEXT,
    query_text TEXT NOT NULL,
    intent TEXT,
    affected_rows INTEGER,
    duration_ms INTEGER,
    status TEXT NOT NULL,
    error_message TEXT,
    executed_at INTEGER NOT NULL,
    FOREIGN KEY (connection_id) REFERENCES db_connections(id) ON DELETE CASCADE,
    FOREIGN KEY (session_id) REFERENCES claude_sessions(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_claude_query_history_conn_id ON claude_query_history(connection_id);
CREATE INDEX IF NOT EXISTS idx_claude_query_history_session_id ON claude_query_history(session_id);
CREATE INDEX IF NOT EXISTS idx_claude_query_history_executed_at ON claude_query_history(executed_at);

-- MCP 서버 상태
CREATE TABLE IF NOT EXISTS mcp_servers (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    name TEXT NOT NULL,
    package_name TEXT NOT NULL,
    scope TEXT NOT NULL,
    status TEXT NOT NULL,
    last_check_at INTEGER,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- 앱 전역 설정
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
