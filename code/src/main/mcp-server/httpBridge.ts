import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ToolName } from './protocol';

/**
 * MCP 서버 ↔ 본 앱 main 통신용 작은 HTTP 브리지.
 *
 * 배경: Claude Code CLI가 .mcp.json 보고 직접 spawn하는 mcp-server.js는
 * Electron의 utilityProcess가 아니므로 process.parentPort가 없다.
 * 따라서 Electron MessageChannel은 사용 불가.
 *
 * 해결: main 프로세스가 localhost HTTP 서버를 띄우고,
 * mcp-server.js가 그 endpoint로 fetch 호출하면 됨.
 *
 * 보안:
 * - 127.0.0.1에만 listen (외부 접근 불가)
 * - 토큰 인증 (BRIDGE_TOKEN 환경변수로 mcp-server.js에 전달)
 * - 포트는 OS가 자동 할당 (충돌 회피)
 */

type ToolHandler = (input: Record<string, unknown>) => Promise<unknown>;
const handlers = new Map<string, ToolHandler>();

let httpServer: Server | null = null;
let bridgePort = 0;
let bridgeToken = '';

export function registerToolHandler(tool: ToolName | string, handler: ToolHandler): void {
  handlers.set(tool, handler);
}

export function getBridgePort(): number {
  return bridgePort;
}

export function getBridgeToken(): string {
  return bridgeToken;
}

export async function startHttpBridge(): Promise<{ port: number; token: string }> {
  if (httpServer) return { port: bridgePort, token: bridgeToken };

  // 무작위 토큰 (mcp-server.js가 환경변수로 받아 헤더에 붙임)
  bridgeToken = generateToken();

  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      // 인증
      if (req.headers['x-bridge-token'] !== bridgeToken) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }

      if (req.method !== 'POST' || req.url !== '/tool') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
        return;
      }

      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c as Buffer));
      req.on('end', () => {
        void (async () => {
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
              tool: string;
              input?: Record<string, unknown>;
            };
            const handler = handlers.get(body.tool);
            if (!handler) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: `unknown tool: ${body.tool}` }));
              return;
            }
            const result = await handler(body.input ?? {});
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, result }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({ ok: false, error: (err as Error).message ?? String(err) })
            );
          }
        })();
      });
    });

    server.on('error', reject);

    // 0 = OS가 자동 할당, 127.0.0.1만 (외부 접근 차단)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      bridgePort = addr.port;
      httpServer = server;
      console.log(`[mcp-bridge] listening at http://127.0.0.1:${bridgePort}`);
      resolve({ port: bridgePort, token: bridgeToken });
    });
  });
}

export function stopHttpBridge(): void {
  if (httpServer) {
    httpServer.close();
    httpServer = null;
    bridgePort = 0;
    bridgeToken = '';
  }
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  // crypto.randomBytes 동기 사용 (Node)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const crypto = require('node:crypto') as typeof import('node:crypto');
  crypto.randomFillSync(bytes);
  return Buffer.from(bytes).toString('hex');
}
