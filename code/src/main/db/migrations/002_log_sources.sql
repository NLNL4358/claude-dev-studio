-- claude-studio 로그 뷰어 (Phase 25-A)
-- 생성일: 2026-04-22
-- 참조: 02-기술_아키텍처.md §6.5 (Phase 25 추가 예정)
--
-- 로그 소스 — 운영 로그 파일/원격 서버를 본 앱에서 tail·검색·Claude 분석용으로 등록.
-- 첫 버전은 source_type='local_file' 만 구현. SSH/Loki/Kibana/Docker/k8s/EventLog는 후속.

CREATE TABLE IF NOT EXISTS log_sources (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    alias TEXT NOT NULL,
    -- 'local_file' | 'ssh_tail' | 'http_loki' | 'http_kibana' | 'docker' | 'k8s' | 'win_eventlog'
    source_type TEXT NOT NULL DEFAULT 'local_file',
    -- local_file 일 때: 절대 경로
    file_path TEXT,
    encoding TEXT NOT NULL DEFAULT 'utf-8',
    description TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_log_sources_project_id ON log_sources(project_id);
