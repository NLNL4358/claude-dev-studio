# ADR-0007: 자체 MCP 서버 = stdio + Electron UtilityProcess

- **상태**: 수락됨
- **일자**: 2026-04-20
- **관련 섹션**: 04-기능상세/Claude_능동제어.md, 02-기술_아키텍처.md
- **관련 ADR**: 0004 (Claude CLI 통합), 0005 (인증), 0008 (GUI 제어)

## 맥락

본 앱은 Claude Code CLI 위임 모델(ADR-0004)을 채택했고, MCP 서버는 외부 서드파티(`@benborla29/mcp-server-mysql` 등)만 등록해 사용자의 DB·웹 등에 접근하게 했다. 그러나 사용자 비전은:

> "Claude가 본 앱의 GUI(탭/뷰어/내부 상태)를 능동 제어하여 코드/DB/웹을 통합 검증"

이를 달성하려면 Claude Code가 **본 앱의 내부 상태와 IPC를 호출할 수 있는 통로**가 필요하다. 외부 MCP는 본 앱과 무관해서 본 앱의 GUI/탭/Project 정보 등에 접근 불가.

따라서 본 앱이 **자체 MCP 서버를 제공**해야 한다.

## 고려한 대안

### A. HTTP REST API + Claude의 fetch 도구
- 장점: 단순. 표준 HTTP
- 단점: Claude Code의 fetch 도구는 안전 제약 (CORS, 임의 URL 차단 등). 본 앱 IPC 직접 호출 어려움. 사용자 추가 인증 필요

### B. MCP HTTP Streamable 서버
- 장점: 원격 접속 가능 (팀 공유)
- 단점: 로컬 단일 사용자 환경에 오버킬. 지연 큼 (100-1,000 ops/sec vs stdio 10,000+)

### C. MCP stdio 서버 + Electron UtilityProcess ← **선택**
- 장점:
  - 로컬 IPC 수준 성능
  - `.mcp.json`에 등록만 하면 Claude Code가 자동 spawn
  - Electron UtilityProcess는 main 프로세스와 MessageChannelMain으로 안전 통신
  - 별도 패키지 설치 불필요 (앱 안에 번들)
- 단점:
  - 자식 프로세스 두 개 관리 (Claude CLI + MCP 서버) — 종료 처리 신중

### D. Claude CLI 안에 직접 통합 (불가)
- Claude CLI는 우리 코드가 아니라 직접 수정 불가

## 결정

**C: MCP stdio 서버 + Electron UtilityProcess**.

세부 결정:
1. **패키지**: `@modelcontextprotocol/sdk` (공식 TypeScript SDK)
2. **Transport**: `StdioServerTransport`
3. **실행 방식**: 본 앱이 시작 시 MCP 서버 스크립트(번들된 .js)를 등록 — Claude Code가 spawn
4. **본 앱 ↔ MCP 서버 통신**: Electron `MessageChannelMain` (UtilityProcess 표준)
5. **도구 분류**: 04-기능상세/Claude_능동제어.md §3 참조 (app/db/git/code/web 5개 카테고리)

## 근거

### 왜 stdio인가
- 로컬 단일 사용자 = 원격 통신 불요
- Claude Code가 표준으로 stdio MCP 자동 spawn 지원 (`.mcp.json`만 작성)
- 처리량/지연이 HTTP 대비 10~100배 우수

### 왜 UtilityProcess인가
- `child_process.fork`보다 Electron 친화적
- main 프로세스와 MessageChannelMain 양방향 통신 표준
- Electron 종료 시 자동 cleanup

### 왜 자체 SDK인가
- MCP 표준 준수 → Claude Code 외 다른 LLM 클라이언트도 활용 가능 (미래 확장)
- 도구 정의 형식이 명확 (Zod 스키마)

## 리스크 및 완화

| 리스크 | 완화 |
|-------|------|
| MCP SDK가 Node 20+ 필요 | Electron 30 내부 Node = v20.x.x. OK |
| 자식 프로세스 leak | `app.on('window-all-closed')`에서 명시 종료 |
| MCP 서버 크래시 | UtilityProcess `exit` 이벤트 감지 + 자동 재시작 (옵션) |
| 도구 권한 남용 | 위험 도구는 사용자 확인 다이얼로그 강제 (db.execute_query 등) |
| Windows path quoting | MCP 서버 경로에 공백 가능 → `--mcp-config=<path>` 형태로 단일 인자 |

## 영향(Consequences)

신규 코드:
- `code/src/main/mcp-server/` (디렉토리 신규)
  - `index.ts`: McpServer + 도구 등록
  - `runner.ts`: UtilityProcess.fork + MessageChannelMain
  - `tools/app.ts`, `tools/db.ts`, `tools/git.ts`, `tools/code.ts`, `tools/web.ts`
- `code/src/main/mcp/configWriter.ts` 확장: claude-dev-studio MCP 자동 등록
- `code/package.json`: `@modelcontextprotocol/sdk` 의존성 추가
- 빌드 설정: MCP 서버 스크립트가 패키지 내 정적 자원으로 포함되어야

기획 문서:
- 01-요구사항.md FR-12 신설
- 04-기능상세/Claude_능동제어.md (본 ADR의 구체)
- 05-로드맵.md Phase 21 신설

## 폐기 조건

- Anthropic이 표준 MCP가 아닌 다른 통합 방식을 도입하면 재검토
- Electron이 UtilityProcess를 deprecate하면 child_process.fork로 전환
