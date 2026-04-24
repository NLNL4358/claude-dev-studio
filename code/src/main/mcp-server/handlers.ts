/**
 * claude-studio MCP 서버의 도구 핸들러 구현체.
 *
 * MCP 서버(stdio child)가 도구 호출을 받으면 parentPort로 ToolRequest 전송 →
 * runner.ts가 이 핸들러 맵에서 함수 찾아 실행 → ToolResponse 반환.
 *
 * 활성 프로젝트는 module-level state로 보관 (claude:start 시점에 갱신).
 * Phase 22에서 uiStore IPC로 정확히 동기화 예정.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { ProjectRepo } from '@main/db/repos/projectRepo';
import type { ConnectionRepo } from '@main/db/repos/connectionRepo';
import type { LogSourceRepo } from '@main/db/repos/logSourceRepo';
import { createDriver } from '@main/drivers/factory';
import { getPassword } from '@main/security/credentials';
import * as git from '@main/git/gitService';
import { gateSql } from '@main/safety/safetyGate';
import { getCurrentWebUrl, setCurrentWebUrl } from '@main/web/webState';
import {
  analyzeFile as logAnalyzeFile,
  getAroundFile as logGetAroundFile,
  listFiles as logListFiles,
  searchFile as logSearchFile,
  tailFile as logTailFile
} from '@main/log/logService';
import { registerToolHandler } from './httpBridge';

let activeProjectId: string | null = null;

export function setActiveProject(projectId: string | null): void {
  activeProjectId = projectId;
}

export function getActiveProjectId(): string | null {
  return activeProjectId;
}

interface RegisterDeps {
  projectRepo: ProjectRepo;
  connRepo: ConnectionRepo;
  logSourceRepo: LogSourceRepo;
  /** GUI 제어용. mainWindow가 destroy되면 해당 도구는 ok=false 반환 */
  getMainWindow: () => BrowserWindow | null;
}

export function registerMcpToolHandlers(deps: RegisterDeps): void {
  const { projectRepo, connRepo, logSourceRepo, getMainWindow } = deps;

  // ── app.* ──
  registerToolHandler('app.get_state', async () => {
    const project = activeProjectId ? projectRepo.findById(activeProjectId) : null;
    return {
      activeProjectId,
      activeProject: project,
      // activeTab/selectedFile 등은 Phase 22에서 uiStore와 통합 후 채움
      activeTab: null,
      activeWebUrl: getCurrentWebUrl()
    };
  });

  registerToolHandler('app.list_projects', async () => projectRepo.list());

  registerToolHandler('app.set_active_tab', async (input) => {
    const key = String(input.key ?? '');
    if (!['info', 'db', 'logs', 'web', 'mcp', 'changes'].includes(key)) {
      throw new Error(`알 수 없는 탭: ${key}`);
    }
    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
      throw new Error('메인 창이 활성화되지 않았습니다.');
    }
    win.webContents.send('ui:tab-changed', key);
    return { ok: true, activeTab: key };
  });

  // ── db.* ──
  registerToolHandler('db.list_connections', async () => {
    if (!activeProjectId) return [];
    return connRepo.listByProject(activeProjectId);
  });

  registerToolHandler('db.list_tables', async (input) => {
    const alias = String(input.alias);
    if (!activeProjectId) throw new Error('활성 프로젝트가 없습니다.');
    const connections = connRepo.listByProject(activeProjectId);
    const conn = connections.find((c) => c.alias === alias);
    if (!conn) throw new Error(`DB 연결을 찾을 수 없습니다: ${alias}`);
    const password = await getPassword(conn.id);
    if (!password) throw new Error('DB 비밀번호가 keytar에 없습니다.');
    const driver = createDriver(conn.dbType);
    try {
      await driver.connect({
        host: conn.host,
        port: conn.port,
        user: conn.username,
        password,
        database: conn.databaseName
      });
      return await driver.getTables();
    } finally {
      await driver.close().catch(() => undefined);
    }
  });

  registerToolHandler('db.get_columns', async (input) => {
    const alias = String(input.alias);
    const table = String(input.table);
    if (!activeProjectId) throw new Error('활성 프로젝트가 없습니다.');
    const connections = connRepo.listByProject(activeProjectId);
    const conn = connections.find((c) => c.alias === alias);
    if (!conn) throw new Error(`DB 연결을 찾을 수 없습니다: ${alias}`);
    const password = await getPassword(conn.id);
    if (!password) throw new Error('DB 비밀번호가 keytar에 없습니다.');
    const driver = createDriver(conn.dbType);
    try {
      await driver.connect({
        host: conn.host,
        port: conn.port,
        user: conn.username,
        password,
        database: conn.databaseName
      });
      return await driver.getColumns(table);
    } finally {
      await driver.close().catch(() => undefined);
    }
  });

  registerToolHandler('db.execute_query', async (input) => {
    const alias = String(input.alias);
    const sql = String(input.sql);
    if (!activeProjectId) throw new Error('활성 프로젝트가 없습니다.');
    const connections = connRepo.listByProject(activeProjectId);
    const conn = connections.find((c) => c.alias === alias);
    if (!conn) throw new Error(`DB 연결을 찾을 수 없습니다: ${alias}`);

    // Phase 24: critical/high 쿼리는 사용자 확인 필수, prod에서 medium도 확인
    const gate = await gateSql(getMainWindow, { conn, sql, source: 'claude' });
    if (!gate.proceed) {
      throw new Error(`[안전장치] ${gate.error} (위험도: ${gate.classification.level})`);
    }

    const password = await getPassword(conn.id);
    if (!password) throw new Error('DB 비밀번호가 keytar에 없습니다.');
    const driver = createDriver(conn.dbType);
    try {
      await driver.connect({
        host: conn.host,
        port: conn.port,
        user: conn.username,
        password,
        database: conn.databaseName
      });
      const result = await driver.query(sql);
      // DB 뷰어에 자동 반영 — SQL 에디터 + 결과 표시
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('ui:tab-changed', 'db');
        win.webContents.send('db:claude-query', {
          connectionAlias: alias,
          connectionId: conn.id,
          sql,
          result
        });
      }
      return result;
    } finally {
      await driver.close().catch(() => undefined);
    }
  });

  // ── git.* ──
  registerToolHandler('git.get_changed_files', async (input) => {
    const cwd = pickCwd(projectRepo);
    if (!cwd) return [];
    const ref = input.ref ? String(input.ref) : undefined;
    return git.diffStatus(cwd, ref);
  });

  registerToolHandler('git.get_file_diff', async (input) => {
    const cwd = pickCwd(projectRepo);
    if (!cwd) throw new Error('코드 경로가 설정되지 않았습니다.');
    const filePath = String(input.filePath);
    const ref = input.ref ? String(input.ref) : undefined;
    return git.diffFile(cwd, filePath, ref);
  });

  // ── code.* ──
  registerToolHandler('code.read_file', async (input) => {
    const cwd = pickCwd(projectRepo);
    if (!cwd) throw new Error('코드 경로가 설정되지 않았습니다.');
    const filePath = String(input.filePath);
    return git.readWorkingFile(cwd, filePath);
  });

  registerToolHandler('code.list_files', async () => {
    const cwd = pickCwd(projectRepo);
    if (!cwd) return [];
    return git.listAllFiles(cwd);
  });

  // ── web.* ── (Phase 23 — 본 앱 webview URL 동기화, 상세 inspect는 Playwright MCP에 위임)
  registerToolHandler('web.get_current_url', async () => {
    return { url: getCurrentWebUrl() };
  });

  registerToolHandler('web.navigate', async (input) => {
    const url = String(input.url ?? '').trim();
    if (!url) throw new Error('url 인자가 필요합니다.');
    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
      throw new Error('메인 창이 활성화되지 않았습니다.');
    }
    win.webContents.send('ui:tab-changed', 'web');
    win.webContents.send('ui:web-navigate', url);
    setCurrentWebUrl(url);
    return { ok: true, url };
  });

  registerToolHandler('web.set_viewport_width', async (input) => {
    const raw = Number(input.width);
    if (!Number.isFinite(raw)) throw new Error('width 인자(숫자)가 필요합니다.');
    const width = Math.min(1920, Math.max(360, Math.round(raw)));
    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
      throw new Error('메인 창이 활성화되지 않았습니다.');
    }
    win.webContents.send('ui:tab-changed', 'web');
    win.webContents.send('ui:web-viewport-changed', width);
    return { ok: true, width };
  });

  // ── log.* (Phase 25-B-folder) — 폴더 모델: 연결=폴더, 안에 여러 파일 ──
  registerToolHandler('log.list_sources', async () => {
    if (!activeProjectId) return [];
    return logSourceRepo.listByProject(activeProjectId);
  });

  registerToolHandler('log.list_files', async (input) => {
    const alias = String(input.alias);
    const source = pickLogSourceByAlias(logSourceRepo, alias);
    return logListFiles(source.id);
  });

  registerToolHandler('log.analyze', async (input) => {
    const alias = String(input.alias);
    const fileName = String(input.fileName);
    const source = pickLogSourceByAlias(logSourceRepo, alias);
    return logAnalyzeFile(source.id, fileName);
  });

  registerToolHandler('log.tail', async (input) => {
    const alias = String(input.alias);
    const fileName = String(input.fileName);
    const lastN = Number(input.lastN ?? 100);
    const source = pickLogSourceByAlias(logSourceRepo, alias);
    return logTailFile(source.id, fileName, lastN);
  });

  registerToolHandler('log.search', async (input) => {
    const alias = String(input.alias);
    const fileName = String(input.fileName);
    const pattern = String(input.pattern);
    const lastN = input.lastN ? Number(input.lastN) : undefined;
    const source = pickLogSourceByAlias(logSourceRepo, alias);
    return logSearchFile(source.id, fileName, pattern, lastN);
  });

  registerToolHandler('log.get_around', async (input) => {
    const alias = String(input.alias);
    const fileName = String(input.fileName);
    const seq = Number(input.seq);
    const windowSize = Number(input.window ?? 5);
    const source = pickLogSourceByAlias(logSourceRepo, alias);
    return logGetAroundFile(source.id, fileName, seq, windowSize);
  });
}

function pickLogSourceByAlias(
  logSourceRepo: LogSourceRepo,
  alias: string
): { id: string } {
  if (!activeProjectId) throw new Error('활성 프로젝트가 없습니다.');
  const sources = logSourceRepo.listByProject(activeProjectId);
  const source = sources.find((s) => s.alias === alias);
  if (!source) throw new Error(`로그 소스를 찾을 수 없습니다: ${alias}`);
  return source;
}

function pickCwd(projectRepo: ProjectRepo): string | null {
  if (!activeProjectId) return null;
  const p = projectRepo.findById(activeProjectId);
  if (!p) return null;
  const cwd = p.codePathBackend ?? p.codePathFrontend ?? null;
  if (cwd && existsSync(cwd)) return cwd;
  return cwd;
}

void join;
