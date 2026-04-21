/**
 * claude-dev-studio MCP 서버 (FR-12).
 *
 * Electron의 main 프로세스가 UtilityProcess.fork로 이 스크립트를 실행한다.
 * Claude Code CLI는 .mcp.json에 등록된 이 서버를 stdio로 spawn하여 도구 목록을 받는다.
 *
 * 통신:
 * - Claude ↔ MCP 서버: stdio JSON-RPC (MCP SDK가 자동 처리)
 * - MCP 서버 ↔ main 프로세스: process.parentPort (UtilityProcess MessageChannel)
 *
 * 이 파일은 main 프로세스 빌드의 별도 entry로 컴파일된다 (electron.vite.config.ts).
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { ToolName, ToolRequest, ToolResponse } from './protocol';

// 매 도구 호출의 응답을 매칭하기 위한 pending 맵
const pending = new Map<string, (resp: ToolResponse) => void>();

// parentPort: UtilityProcess가 main과 통신하는 MessageChannel
// (Node.js 환경에서는 process가 process.parentPort를 갖는다)
declare const process: NodeJS.Process & {
  parentPort?: {
    on(event: 'message', listener: (e: { data: unknown }) => void): void;
    postMessage(value: unknown): void;
  };
};

function callMain(tool: ToolName, input: Record<string, unknown>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (!process.parentPort) {
      reject(new Error('parentPort 없음 — UtilityProcess가 아닌 환경에서 실행됨.'));
      return;
    }
    const id = randomUUID();
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`도구 호출 타임아웃 (30s): ${tool}`));
    }, 30_000);
    pending.set(id, (resp) => {
      clearTimeout(timer);
      if (resp.ok) resolve(resp.result);
      else reject(new Error(resp.error ?? '알 수 없는 오류'));
    });
    const req: ToolRequest = { id, tool, input };
    process.parentPort.postMessage(req);
  });
}

// main → MCP 서버 응답 수신
process.parentPort?.on('message', (e: { data: unknown }) => {
  const resp = e.data as ToolResponse;
  const cb = pending.get(resp.id);
  if (cb) {
    pending.delete(resp.id);
    cb(resp);
  }
});

// ── MCP 서버 + 도구 등록 ──

const server = new McpServer({
  name: 'claude-dev-studio',
  version: '0.1.0'
});

// app.* — GUI 상태 / 제어
server.registerTool(
  'app_get_state',
  {
    description: '본 앱(claude-dev-studio)의 현재 상태(활성 프로젝트, 활성 탭 등)를 조회',
    inputSchema: {}
  },
  async () => {
    const result = await callMain('app.get_state', {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'app_list_projects',
  {
    description: '본 앱에 등록된 모든 프로젝트 목록',
    inputSchema: {}
  },
  async () => {
    const result = await callMain('app.list_projects', {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'app_set_active_tab',
  {
    description: '본 앱의 중앙 패널 탭을 전환 (사용자 화면 변경)',
    inputSchema: {
      key: z.enum(['info', 'db', 'web', 'mcp', 'changes']).describe('전환할 탭')
    }
  },
  async ({ key }) => {
    const result = await callMain('app.set_active_tab', { key });
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  }
);

// db.* — DB 조회/조작
server.registerTool(
  'db_list_connections',
  {
    description: '활성 프로젝트의 등록된 DB 연결 목록',
    inputSchema: {}
  },
  async () => {
    const result = await callMain('db.list_connections', {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'db_list_tables',
  {
    description: '특정 DB 연결의 테이블 목록 조회',
    inputSchema: {
      alias: z.string().describe('DB 연결 별칭')
    }
  },
  async ({ alias }) => {
    const result = await callMain('db.list_tables', { alias });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'db_get_columns',
  {
    description: '특정 테이블의 컬럼 구조 조회',
    inputSchema: {
      alias: z.string().describe('DB 연결 별칭'),
      table: z.string().describe('테이블 이름')
    }
  },
  async ({ alias, table }) => {
    const result = await callMain('db.get_columns', { alias, table });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'db_execute_query',
  {
    description: 'SQL 실행. 안전장치 자동 통과 (critical/high는 사용자 확인 필요).',
    inputSchema: {
      alias: z.string().describe('DB 연결 별칭'),
      sql: z.string().describe('실행할 SQL'),
      dryRun: z.boolean().optional().describe('true면 실제 실행 없이 영향 행 수만 반환')
    }
  },
  async ({ alias, sql, dryRun }) => {
    const result = await callMain('db.execute_query', { alias, sql, dryRun });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// git.* — 코드 변경
server.registerTool(
  'git_get_changed_files',
  {
    description: '현재 git 변경 파일 목록 (working tree vs HEAD)',
    inputSchema: {
      ref: z.string().optional().describe('기준 ref (없으면 working tree)')
    }
  },
  async ({ ref }) => {
    const result = await callMain('git.get_changed_files', { ref });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'git_get_file_diff',
  {
    description: '특정 파일의 git diff (before/after)',
    inputSchema: {
      filePath: z.string().describe('파일 경로 (cwd 기준)'),
      ref: z.string().optional()
    }
  },
  async ({ filePath, ref }) => {
    const result = await callMain('git.get_file_diff', { filePath, ref });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// code.* — 코드 파일 읽기
server.registerTool(
  'code_read_file',
  {
    description: '활성 프로젝트의 코드 폴더 안 파일 읽기 (read-only)',
    inputSchema: {
      filePath: z.string().describe('파일 경로 (cwd 기준)')
    }
  },
  async ({ filePath }) => {
    const result = await callMain('code.read_file', { filePath });
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  }
);

server.registerTool(
  'code_list_files',
  {
    description: '활성 프로젝트의 모든 파일 경로 목록',
    inputSchema: {}
  },
  async () => {
    const result = await callMain('code.list_files', {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// MCP 서버 시작
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // 로깅은 stderr (stdout은 JSON-RPC 채널)
  console.error('[claude-dev-studio MCP] server started');
}

main().catch((err) => {
  console.error('[claude-dev-studio MCP] fatal:', err);
  process.exit(1);
});
