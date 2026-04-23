-- claude-studio Phase 25-B: 로그 연결 SSH 원격 tail 지원
-- 생성일: 2026-04-23
--
-- log_sources 테이블에 SSH 관련 컬럼 추가.
-- source_type='ssh_tail' 일 때 사용. 비밀번호/passphrase는 keytar 별도 저장.

ALTER TABLE log_sources ADD COLUMN ssh_host TEXT;
ALTER TABLE log_sources ADD COLUMN ssh_port INTEGER DEFAULT 22;
ALTER TABLE log_sources ADD COLUMN ssh_user TEXT;
-- 'password' | 'key'
ALTER TABLE log_sources ADD COLUMN ssh_auth_method TEXT;
-- 키 인증 시 키 파일 절대 경로 (키 자체는 디스크에 그대로, keytar에 안 넣음)
ALTER TABLE log_sources ADD COLUMN ssh_key_path TEXT;
-- ssh_tail 일 때 원격 경로 (file_path는 local_file일 때만 사용)
ALTER TABLE log_sources ADD COLUMN remote_file_path TEXT;
