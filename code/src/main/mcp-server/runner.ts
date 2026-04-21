/**
 * Phase 22 변경: utilityProcess.fork 제거.
 * Claude는 .mcp.json 보고 직접 mcp-server.js를 spawn하므로 본 앱이 별도 fork할 필요 없음.
 * 본 앱이 해야 할 일은:
 * 1. HTTP 브리지 시작 (httpBridge.ts) — mcp-server.js가 fetch로 호출
 * 2. configWriter에 mcp-server.js 경로 + 브리지 PORT/TOKEN 전달 → .mcp.json에 등록
 */

import { join } from 'node:path';
import { app } from 'electron';
import { startHttpBridge, stopHttpBridge, getBridgePort, getBridgeToken } from './httpBridge';

let started = false;

function serverScriptPath(): string {
  // dev/prod 모두 out/main/mcp-server.js로 빌드됨
  return join(__dirname, 'mcp-server.js');
}

export async function startMcpServer(): Promise<void> {
  if (started) return;
  await startHttpBridge();
  started = true;
}

export function stopMcpServer(): void {
  stopHttpBridge();
  started = false;
}

/** Claude Code CLI에 전달할 .mcp.json entry */
export function getMcpServerEntry(): { command: string; args: string[]; env: Record<string, string> } {
  return {
    command: process.execPath, // Electron 실행파일을 node 모드로 사용
    args: [serverScriptPath()],
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      CDS_BRIDGE_PORT: String(getBridgePort()),
      CDS_BRIDGE_TOKEN: getBridgeToken()
    }
  };
}

void app;
