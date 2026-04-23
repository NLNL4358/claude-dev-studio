/**
 * claude-studio MCP 서버 (FR-12).
 *
 * Claude Code CLI가 .mcp.json 보고 직접 spawn한다.
 * 도구 호출이 들어오면 본 앱 main 프로세스의 HTTP 브리지로 fetch.
 *
 * 환경변수:
 * - CDS_BRIDGE_PORT: 본 앱 HTTP 브리지 포트
 * - CDS_BRIDGE_TOKEN: 인증 토큰 (Header X-Bridge-Token)
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import type { ToolName } from './protocol';

const BRIDGE_PORT = process.env.CDS_BRIDGE_PORT ?? '0';
const BRIDGE_TOKEN = process.env.CDS_BRIDGE_TOKEN ?? '';
const BRIDGE_URL = `http://127.0.0.1:${BRIDGE_PORT}/tool`;

async function callBridge(tool: ToolName, input: Record<string, unknown>): Promise<unknown> {
  if (!BRIDGE_PORT || BRIDGE_PORT === '0' || !BRIDGE_TOKEN) {
    throw new Error('CDS_BRIDGE_PORT/TOKEN 환경변수가 설정되지 않았습니다.');
  }
  const res = await fetch(BRIDGE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Bridge-Token': BRIDGE_TOKEN
    },
    body: JSON.stringify({ tool, input })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`bridge ${res.status}: ${body || res.statusText}`);
  }
  const data = (await res.json()) as { ok?: boolean; result?: unknown; error?: string };
  if (!data.ok) {
    throw new Error(data.error ?? '알 수 없는 도구 오류');
  }
  return data.result;
}

const server = new McpServer({
  name: 'claude-studio',
  version: '0.1.0'
});

// ── app.* ──
server.registerTool(
  'app_get_state',
  {
    description: '본 앱(claude-studio)의 현재 상태(활성 프로젝트, 활성 탭 등)를 조회',
    inputSchema: {}
  },
  async () => {
    const result = await callBridge('app.get_state', {});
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
    const result = await callBridge('app.list_projects', {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'app_set_active_tab',
  {
    description: '본 앱의 중앙 패널 탭을 전환 (사용자 화면 변경)',
    inputSchema: {
      key: z
        .enum(['info', 'db', 'logs', 'web', 'mcp', 'changes'])
        .describe('전환할 탭')
    }
  },
  async ({ key }) => {
    const result = await callBridge('app.set_active_tab', { key });
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  }
);

// ── db.* ──
server.registerTool(
  'db_list_connections',
  {
    description: '활성 프로젝트의 등록된 DB 연결 목록',
    inputSchema: {}
  },
  async () => {
    const result = await callBridge('db.list_connections', {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'db_list_tables',
  {
    description: '특정 DB 연결의 테이블 목록 조회',
    inputSchema: { alias: z.string().describe('DB 연결 별칭') }
  },
  async ({ alias }) => {
    const result = await callBridge('db.list_tables', { alias });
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
    const result = await callBridge('db.get_columns', { alias, table });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'db_execute_query',
  {
    description: 'SQL 실행. 본 앱이 안전장치로 critical/high 쿼리는 사용자 확인 후 실행 (Phase 24).',
    inputSchema: {
      alias: z.string().describe('DB 연결 별칭'),
      sql: z.string().describe('실행할 SQL'),
      dryRun: z.boolean().optional().describe('true면 실제 실행 없이 영향 행 수만 반환')
    }
  },
  async ({ alias, sql, dryRun }) => {
    const result = await callBridge('db.execute_query', { alias, sql, dryRun });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// ── git.* ──
server.registerTool(
  'git_get_changed_files',
  {
    description: '현재 git 변경 파일 목록',
    inputSchema: { ref: z.string().optional() }
  },
  async ({ ref }) => {
    const result = await callBridge('git.get_changed_files', { ref });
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
    const result = await callBridge('git.get_file_diff', { filePath, ref });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// ── code.* ──
server.registerTool(
  'code_read_file',
  {
    description: '활성 프로젝트의 코드 폴더 안 파일 읽기 (read-only)',
    inputSchema: { filePath: z.string().describe('파일 경로 (cwd 기준)') }
  },
  async ({ filePath }) => {
    const result = await callBridge('code.read_file', { filePath });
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
    const result = await callBridge('code.list_files', {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// ── web.* ── (Phase 23 — Playwright MCP와 본 앱 webview URL 동기화)
server.registerTool(
  'web_get_current_url',
  {
    description: '본 앱 내장 웹뷰어의 현재 URL. Playwright MCP로 인스펙트 전 이 URL로 navigate하면 사용자 화면과 일치.',
    inputSchema: {}
  },
  async () => {
    const result = await callBridge('web.get_current_url', {});
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  }
);

server.registerTool(
  'web_navigate',
  {
    description: '본 앱 내장 웹뷰어를 지정 URL로 이동 (탭도 web으로 전환). Playwright MCP의 browser_navigate와 함께 사용하면 사용자가 같은 화면을 볼 수 있다.',
    inputSchema: { url: z.string().url().describe('이동할 URL') }
  },
  async ({ url }) => {
    const result = await callBridge('web.navigate', { url });
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  }
);

server.registerTool(
  'web_set_viewport_width',
  {
    description:
      '본 앱 내장 웹뷰어의 viewport 폭(designWidth)을 변경. 모바일/태블릿/데스크톱 폼팩터로 페이지가 어떻게 보이는지 사용자에게 직접 보여줄 때 사용. 권장 값: 360(모바일S), 414(모바일L), 768(태블릿), 1280(랩톱), 1920(데스크톱).',
    inputSchema: {
      width: z.number().int().min(360).max(1920).describe('viewport 폭 (px, 360~1920)')
    }
  },
  async ({ width }) => {
    const result = await callBridge('web.set_viewport_width', { width });
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  }
);

// ── log.* (Phase 25-A) — 활성 프로젝트의 로그 소스 ──
server.registerTool(
  'log_list_sources',
  {
    description: '활성 프로젝트에 등록된 로그 소스 목록 (alias, sourceType, filePath 등)',
    inputSchema: {}
  },
  async () => {
    const result = await callBridge('log.list_sources', {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'log_tail',
  {
    description:
      '특정 로그 소스의 마지막 N줄을 반환. 자동 감지된 타임스탬프·레벨이 함께 포함됨. 단발 조회 (구독 X).',
    inputSchema: {
      alias: z.string().describe('로그 소스 별칭'),
      lastN: z.number().int().min(1).max(5000).optional().describe('가져올 라인 수 (기본 100)')
    }
  },
  async ({ alias, lastN }) => {
    const result = await callBridge('log.tail', { alias, lastN });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'log_search',
  {
    description:
      '특정 로그 소스에서 정규식 패턴 매칭. 마지막 lastN줄에서 검색 (기본 1000). ERROR 패턴 분석, 특정 사용자 ID 추적 등에 사용.',
    inputSchema: {
      alias: z.string().describe('로그 소스 별칭'),
      pattern: z.string().describe('검색 정규식 (대소문자 무시)'),
      lastN: z.number().int().min(1).max(5000).optional().describe('검색 범위 라인 수 (기본 1000)')
    }
  },
  async ({ alias, pattern, lastN }) => {
    const result = await callBridge('log.search', { alias, pattern, lastN });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  'log_get_around',
  {
    description:
      '특정 라인(seq) 주변 ±window 라인 컨텍스트. log_search로 매치된 라인의 전후 맥락이 필요할 때.',
    inputSchema: {
      alias: z.string().describe('로그 소스 별칭'),
      seq: z.number().int().describe('기준 라인 seq (log_search/tail 결과의 LogEntry.seq)'),
      window: z.number().int().min(1).max(50).optional().describe('전후 라인 수 (기본 5)')
    }
  },
  async ({ alias, seq, window }) => {
    const result = await callBridge('log.get_around', { alias, seq, window });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[claude-studio MCP] server started; bridge=' + BRIDGE_URL);
}

main().catch((err) => {
  console.error('[claude-studio MCP] fatal:', err);
  process.exit(1);
});
