-- claude-studio Phase 25-B-folder: 로그 연결 폴더 모델
-- 생성일: 2026-04-23
--
-- 종래의 단일 파일 모델(file_path / remote_file_path)은 톰캣처럼 매일 회전되는
-- 환경에 부적합 — 매일 catalina.YYYY-MM-DD.log 가 새로 생기면 매번 재등록 필요.
-- DB 연결이 "DB 인스턴스 1개 = 1 연결, 그 안의 테이블 N개"를 보듯,
-- 로그 연결도 "폴더 1개 = 1 연결, 그 안의 파일 N개" 모델로 재설계한다.
--
-- 옛 컬럼(file_path, remote_file_path)은 호환을 위해 남겨두고 NULL 허용.
-- v2에서 schema 정리 시 drop 예정.

-- 로컬 파일 모드일 때 폴더 절대 경로
ALTER TABLE log_sources ADD COLUMN folder_path TEXT;
-- SSH 모드일 때 원격 폴더 경로
ALTER TABLE log_sources ADD COLUMN remote_folder_path TEXT;
-- 콤마 분리 glob 패턴 (예: '*.log,*.txt'). 빈 문자열 = 모든 파일
ALTER TABLE log_sources ADD COLUMN file_pattern TEXT NOT NULL DEFAULT '';
