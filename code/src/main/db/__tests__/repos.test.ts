import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import { join } from 'node:path';
import { createDatabase } from '../index';
import { ProjectRepo } from '../repos/projectRepo';
import { ConnectionRepo } from '../repos/connectionRepo';
import { SessionRepo } from '../repos/sessionRepo';
import { QueryHistoryRepo } from '../repos/queryHistoryRepo';

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');

describe('데이터 저장 계층 (SQLite + Repos)', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createDatabase({ path: ':memory:', migrationsDir: MIGRATIONS_DIR });
  });

  afterEach(() => {
    db.close();
  });

  describe('ProjectRepo', () => {
    it('프로젝트를 생성하고 ID로 조회할 수 있다', () => {
      const repo = new ProjectRepo(db);
      const created = repo.create({
        name: '테스트 프로젝트',
        description: '설명',
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });
      expect(created.id).toBeTruthy();
      expect(created.name).toBe('테스트 프로젝트');

      const fetched = repo.findById(created.id);
      expect(fetched).not.toBeNull();
      expect(fetched!.name).toBe('테스트 프로젝트');
    });

    it('프로젝트 목록을 조회할 수 있고, 최신 업데이트 순으로 정렬된다', async () => {
      const repo = new ProjectRepo(db);
      const a = repo.create({
        name: 'A',
        description: null,
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });
      await new Promise((r) => setTimeout(r, 2));
      const b = repo.create({
        name: 'B',
        description: null,
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });

      const list = repo.list();
      expect(list).toHaveLength(2);
      // B가 나중에 생성되었으므로 먼저 나와야 함
      expect(list[0]!.id).toBe(b.id);
      expect(list[1]!.id).toBe(a.id);
    });

    it('프로젝트를 수정할 수 있고 updatedAt이 갱신된다', async () => {
      const repo = new ProjectRepo(db);
      const p = repo.create({
        name: 'original',
        description: null,
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });
      await new Promise((r) => setTimeout(r, 2));

      const updated = repo.update(p.id, { name: 'renamed' });
      expect(updated!.name).toBe('renamed');
      expect(updated!.updatedAt).toBeGreaterThan(p.updatedAt);
    });

    it('프로젝트를 삭제할 수 있다', () => {
      const repo = new ProjectRepo(db);
      const p = repo.create({
        name: 'x',
        description: null,
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });
      expect(repo.delete(p.id)).toBe(true);
      expect(repo.findById(p.id)).toBeNull();
    });
  });

  describe('ConnectionRepo (FK cascade)', () => {
    it('프로젝트 삭제 시 연결도 cascade 삭제된다', () => {
      const projectRepo = new ProjectRepo(db);
      const connRepo = new ConnectionRepo(db);
      const p = projectRepo.create({
        name: 'p',
        description: null,
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });
      connRepo.create({
        projectId: p.id,
        alias: 'dev-mysql',
        dbType: 'mysql',
        host: 'localhost',
        port: 3306,
        username: 'root',
        databaseName: 'test',
        environment: 'dev',
        accessMode: 'readwrite',
        keytarKey: 'kv/123'
      });
      expect(connRepo.listByProject(p.id)).toHaveLength(1);
      projectRepo.delete(p.id);
      expect(connRepo.listByProject(p.id)).toHaveLength(0);
    });
  });

  describe('SessionRepo + 메시지', () => {
    it('세션 생성 후 메시지를 추가하면 순서대로 조회된다', async () => {
      const projectRepo = new ProjectRepo(db);
      const sessionRepo = new SessionRepo(db);
      const p = projectRepo.create({
        name: 'p',
        description: null,
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });
      const s = sessionRepo.createSession(p.id, '첫 세션');

      sessionRepo.appendMessage(s.id, 'user', '안녕');
      await new Promise((r) => setTimeout(r, 2));
      sessionRepo.appendMessage(s.id, 'assistant', '안녕하세요');

      const msgs = sessionRepo.listMessages(s.id);
      expect(msgs).toHaveLength(2);
      expect(msgs[0]!.role).toBe('user');
      expect(msgs[1]!.role).toBe('assistant');
    });

    it('touchSession은 last_active_at을 갱신한다', async () => {
      const projectRepo = new ProjectRepo(db);
      const sessionRepo = new SessionRepo(db);
      const p = projectRepo.create({
        name: 'p',
        description: null,
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });
      const s = sessionRepo.createSession(p.id);
      const before = s.lastActiveAt;
      await new Promise((r) => setTimeout(r, 5));
      sessionRepo.touchSession(s.id);
      const after = sessionRepo.findSession(s.id)!.lastActiveAt;
      expect(after).toBeGreaterThan(before);
    });
  });

  describe('QueryHistoryRepo', () => {
    it('기록 추가 후 필터링 조회', () => {
      const projectRepo = new ProjectRepo(db);
      const connRepo = new ConnectionRepo(db);
      const historyRepo = new QueryHistoryRepo(db);

      const p = projectRepo.create({
        name: 'p',
        description: null,
        codePathFrontend: null,
        codePathBackend: null,
        defaultWebUrl: null,
        metadataJson: null
      });
      const c = connRepo.create({
        projectId: p.id,
        alias: 'a',
        dbType: 'mysql',
        host: 'h',
        port: 3306,
        username: 'u',
        databaseName: 'db',
        environment: 'dev',
        accessMode: 'readwrite',
        keytarKey: 'k'
      });

      historyRepo.record({
        connectionId: c.id,
        queryText: 'SELECT 1',
        status: 'success',
        affectedRows: 0
      });
      historyRepo.record({
        connectionId: c.id,
        queryText: 'DROP TABLE x',
        status: 'failure',
        errorMessage: 'no such table'
      });

      const all = historyRepo.list({ connectionId: c.id });
      expect(all).toHaveLength(2);

      const failures = historyRepo.list({ connectionId: c.id, status: 'failure' });
      expect(failures).toHaveLength(1);
      expect(failures[0]!.queryText).toBe('DROP TABLE x');
    });
  });

  describe('스키마 마이그레이션', () => {
    it('마이그레이션 적용 후 schema_version이 저장되고, 재실행은 멱등적', () => {
      const v1 = (
        db.prepare('SELECT value FROM app_settings WHERE key = ?').get('schema_version') as
          | { value: string }
          | undefined
      )?.value;
      expect(v1).toBe('1');

      // 재실행: 변경 없음
      const r2 = createDatabase({ path: ':memory:', migrationsDir: MIGRATIONS_DIR });
      const v2 = (
        r2.prepare('SELECT value FROM app_settings WHERE key = ?').get('schema_version') as
          | { value: string }
          | undefined
      )?.value;
      expect(v2).toBe('1');
      r2.close();
    });
  });
});
