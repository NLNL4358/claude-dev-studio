/**
 * 본 앱 웹뷰어의 현재 URL을 main 프로세스에서 추적.
 * Phase 23 — Claude가 Playwright MCP로 인스펙트하기 전에 본 앱 webview의 URL을
 * 알 수 있도록 한다 (app.get_state, web.get_current_url 도구).
 *
 * Renderer의 WebViewerView가 'ui:web-url-changed' IPC로 알림 → 여기에 저장.
 * 역방향: web.navigate 도구 호출 시 mainWindow에 'ui:web-navigate' 이벤트 송신
 * → WebViewerView가 webview.src를 변경.
 */

import { ipcMain } from 'electron';

let currentWebUrl: string | null = null;

export function getCurrentWebUrl(): string | null {
  return currentWebUrl;
}

export function setCurrentWebUrl(url: string | null): void {
  currentWebUrl = url;
}

export function registerWebStateHandlers(): void {
  ipcMain.handle('ui:web-url-changed', (_e, url: string) => {
    currentWebUrl = url;
    return { ok: true };
  });
}
