import { writeFileSync, readFileSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DbConnection, DbType } from '@shared/types';
import { PLAYWRIGHT_MCP_VERSION } from '@main/utils/playwrightWarmup';

/**
 * .env 및 .mcp.json 자동 생성·갱신.
 * 04-기능상세/DB_연결_관리.md §3 참고.
 */

// ── MCP 서버 패키지 매핑 ──

interface McpPackageInfo {
  command: string;
  args: string[];
  envMapping: Record<string, string>;
  /** ALLOW_*_OPERATION 키 목록 */
  allowFlags?: string[];
}

const MCP_REGISTRY: Partial<Record<DbType, McpPackageInfo>> = {
  mysql: {
    command: 'npx',
    args: ['-y', '@benborla29/mcp-server-mysql'],
    envMapping: {
      MYSQL_HOST: 'host',
      MYSQL_PORT: 'port',
      MYSQL_USER: 'username',
      MYSQL_PASS: 'password',
      MYSQL_DB: 'databaseName'
    },
    allowFlags: ['ALLOW_INSERT_OPERATION', 'ALLOW_UPDATE_OPERATION', 'ALLOW_DELETE_OPERATION']
  },
  mariadb: {
    command: 'npx',
    args: ['-y', '@benborla29/mcp-server-mysql'],
    envMapping: {
      MYSQL_HOST: 'host',
      MYSQL_PORT: 'port',
      MYSQL_USER: 'username',
      MYSQL_PASS: 'password',
      MYSQL_DB: 'databaseName'
    },
    allowFlags: ['ALLOW_INSERT_OPERATION', 'ALLOW_UPDATE_OPERATION', 'ALLOW_DELETE_OPERATION']
  },
  postgresql: {
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres'],
    envMapping: {
      POSTGRES_HOST: 'host',
      POSTGRES_PORT: 'port',
      POSTGRES_USER: 'username',
      POSTGRES_PASSWORD: 'password',
      POSTGRES_DB: 'databaseName'
    }
  }
};

// ── .env 생성 ──

export interface EnvEntry {
  connection: DbConnection;
  password: string;
}

export function generateEnvContent(entries: EnvEntry[]): string {
  const lines = [
    '# claude-dev-studio 자동 생성 — UI에서 관리하세요.',
    `# 생성일: ${new Date().toISOString()}`,
    ''
  ];
  for (const { connection: c, password } of entries) {
    const prefix = sanitizeEnvKey(c.alias);
    lines.push(`# --- Connection: ${c.alias} (${c.dbType}) ---`);
    lines.push(`${prefix}_HOST=${c.host}`);
    lines.push(`${prefix}_PORT=${c.port}`);
    lines.push(`${prefix}_USER=${c.username}`);
    lines.push(`${prefix}_PASSWORD=${password}`);
    lines.push(`${prefix}_DATABASE=${c.databaseName}`);
    lines.push('');
  }
  return lines.join('\n');
}

function sanitizeEnvKey(alias: string): string {
  return alias.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

// ── .mcp.json 생성 ──

interface McpJsonStructure {
  mcpServers: Record<string, {
    command: string;
    args: string[];
    env: Record<string, string>;
  }>;
}

export function generateMcpJson(entries: EnvEntry[]): McpJsonStructure {
  const mcpServers: McpJsonStructure['mcpServers'] = {};
  for (const { connection: c, password } of entries) {
    const registry = MCP_REGISTRY[c.dbType];
    if (!registry) continue;

    const serverKey = `${c.dbType}-${sanitizeEnvKey(c.alias).toLowerCase()}`;
    const env: Record<string, string> = {};

    for (const [envKey, field] of Object.entries(registry.envMapping)) {
      const value = field === 'password' ? password : String(c[field as keyof DbConnection] ?? '');
      env[envKey] = value;
    }

    // 읽기전용이면 쓰기 금지
    if (registry.allowFlags) {
      const allow = c.accessMode === 'readwrite' ? 'true' : 'false';
      for (const flag of registry.allowFlags) {
        env[flag] = allow;
      }
    }

    mcpServers[serverKey] = {
      command: registry.command,
      args: [...registry.args],
      env
    };
  }
  return { mcpServers };
}

// ── 파일 쓰기 ──

/** 본 앱 자체 MCP 서버 entry (claude-dev-studio MCP 서버가 항상 등록되도록) */
export interface SelfMcpEntry {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export function writeConfigFiles(
  targetDir: string,
  entries: EnvEntry[],
  selfMcp?: SelfMcpEntry
): { envPath: string; mcpPath: string } {
  const envPath = join(targetDir, '.env');
  const mcpPath = join(targetDir, '.mcp.json');

  // 기존 파일 백업
  if (existsSync(mcpPath)) {
    const ts = Date.now();
    copyFileSync(mcpPath, `${mcpPath}.backup-${ts}`);
  }

  // .env 파일 생성
  writeFileSync(envPath, generateEnvContent(entries), 'utf-8');

  // .mcp.json 병합 (기존 엔트리 보존)
  let existing: McpJsonStructure = { mcpServers: {} };
  if (existsSync(mcpPath)) {
    try {
      existing = JSON.parse(readFileSync(mcpPath, 'utf-8'));
    } catch {
      // 파싱 실패 시 새로 생성
    }
  }

  const generated = generateMcpJson(entries);

  // claude-dev-studio MCP 서버 자동 등록 (FR-12.1)
  const selfMcpEntry: McpJsonStructure['mcpServers'] = selfMcp
    ? {
        'claude-dev-studio': {
          command: selfMcp.command,
          args: selfMcp.args,
          env: selfMcp.env
        }
      }
    : {};

  // Playwright MCP 자동 등록 (Phase 23, FR-12.6 — 웹뷰어 inspect)
  // 버전 고정: latest 조회 라운드트립 절약 + 재현성. 앱 시작 시 warmup으로 npx 캐시됨.
  const playwrightEntry: McpJsonStructure['mcpServers'] = {
    playwright: {
      command: 'npx',
      args: ['-y', `@playwright/mcp@${PLAYWRIGHT_MCP_VERSION}`, '--headless'],
      env: {}
    }
  };

  const merged: McpJsonStructure = {
    mcpServers: {
      ...existing.mcpServers,
      ...generated.mcpServers,
      ...selfMcpEntry,
      ...playwrightEntry
    }
  };
  writeFileSync(mcpPath, JSON.stringify(merged, null, 2), 'utf-8');

  // .gitignore에 .env 추가 (없으면)
  ensureGitignore(targetDir);

  return { envPath, mcpPath };
}

function ensureGitignore(dir: string): void {
  const gitignorePath = join(dir, '.gitignore');
  if (existsSync(gitignorePath)) {
    const content = readFileSync(gitignorePath, 'utf-8');
    if (!content.includes('.env')) {
      writeFileSync(gitignorePath, content + '\n.env\n', 'utf-8');
    }
  } else {
    writeFileSync(gitignorePath, '.env\n', 'utf-8');
  }
}
