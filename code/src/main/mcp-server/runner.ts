import { utilityProcess, type UtilityProcess, app } from 'electron';
import { join } from 'node:path';
import type { ToolRequest, ToolResponse } from './protocol';

/**
 * claude-dev-studio MCP 서버를 UtilityProcess로 실행하고
 * 도구 요청을 본 앱의 핸들러로 라우팅한다.
 */

let mcpProc: UtilityProcess | null = null;
type ToolHandler = (input: Record<string, unknown>) => Promise<unknown>;
const handlers = new Map<string, ToolHandler>();

/** 도구 핸들러 등록 (main의 다른 모듈이 호출) */
export function registerToolHandler(tool: string, handler: ToolHandler): void {
  handlers.set(tool, handler);
}

/** 빌드된 MCP 서버 스크립트 경로 */
function serverScriptPath(): string {
  // dev/prod 모두 out/main/mcp-server.js로 빌드됨 (electron.vite.config.ts entry)
  return join(__dirname, 'mcp-server.js');
}

/** UtilityProcess로 MCP 서버 실행 */
export function startMcpServer(): void {
  if (mcpProc) return;
  const script = serverScriptPath();

  mcpProc = utilityProcess.fork(script, [], {
    serviceName: 'claude-dev-studio-mcp',
    stdio: 'pipe'
  });

  mcpProc.on('spawn', () => {
    console.log('[mcp-server] spawned');
  });

  mcpProc.on('exit', (code) => {
    console.log('[mcp-server] exited:', code);
    mcpProc = null;
  });

  // MCP 서버 stderr 로그 (stdout은 Claude CLI와의 JSON-RPC라 건드리지 X)
  mcpProc.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(`[mcp-server] ${chunk.toString('utf-8')}`);
  });

  // 도구 요청 수신
  mcpProc.on('message', async (msg: ToolRequest) => {
    if (!msg || !msg.id || !msg.tool) return;
    const handler = handlers.get(msg.tool);
    let resp: ToolResponse;
    if (!handler) {
      resp = { id: msg.id, ok: false, error: `Unknown tool: ${msg.tool}` };
    } else {
      try {
        const result = await handler(msg.input ?? {});
        resp = { id: msg.id, ok: true, result };
      } catch (err) {
        resp = { id: msg.id, ok: false, error: (err as Error).message };
      }
    }
    mcpProc?.postMessage(resp);
  });
}

export function stopMcpServer(): void {
  if (mcpProc) {
    mcpProc.kill();
    mcpProc = null;
  }
}

/** Claude Code CLI에 전달할 .mcp.json entry (configWriter에서 사용) */
export function getMcpServerEntry(): { command: string; args: string[]; env: Record<string, string> } {
  return {
    command: process.execPath, // Electron의 node 사용. 다만 실제로는 별도 Node 필요할 수도
    args: [serverScriptPath()],
    env: {
      ELECTRON_RUN_AS_NODE: '1' // Electron을 일반 node로 실행하는 환경변수
    }
  };
}

void app; // (참조 유지 — 향후 user data path 등 활용 예상)
