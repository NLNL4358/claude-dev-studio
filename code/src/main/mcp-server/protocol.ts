/**
 * MCP 서버 ↔ 메인 프로세스 메시지 프로토콜.
 * Electron MessageChannelMain (또는 fallback) 통해 양방향 JSON 메시지.
 *
 * 흐름:
 * - MCP 서버: Claude가 도구 호출 → 도구 핸들러가 main으로 request 전송 → main 응답 대기 → 결과 반환
 * - main: request 수신 → 본 앱 IPC/repo 호출 → response 전송
 */

export type ToolName =
  | 'app.get_state'
  | 'app.list_projects'
  | 'app.set_active_tab'
  | 'db.list_connections'
  | 'db.list_tables'
  | 'db.get_columns'
  | 'db.execute_query'
  | 'git.get_changed_files'
  | 'git.get_file_diff'
  | 'code.read_file'
  | 'code.list_files'
  | 'web.get_current_url'
  | 'web.navigate'
  | 'web.set_viewport_width'
  | 'log.list_sources'
  | 'log.list_files'
  | 'log.analyze'
  | 'log.tail'
  | 'log.search'
  | 'log.get_around';

export interface ToolRequest {
  /** 매 요청 고유 ID (응답 매칭) */
  id: string;
  tool: ToolName;
  /** 도구 입력 (도구별로 형식 다름) */
  input: Record<string, unknown>;
}

export interface ToolResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}
