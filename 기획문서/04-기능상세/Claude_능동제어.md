# Claude 능동 제어 — 상세 기획

> 관련 요구사항: FR-12 (Claude의 본 앱 GUI/도구 능동 제어)
> 관련 ADR: 0007 (자체 MCP 서버), 0008 (GUI 제어 via IPC)
> 관련 문서: Claude_채팅.md (대화 UX), Claude_연결.md (인증)

---

## 1. 목적과 비전

본 앱의 한 줄 포지션:

> "Claude가 본 앱을 능동 제어하여 코드/DB/웹을 직접 검증하고 결론을 도출하는 데스크톱 워크스페이스"

핵심 시나리오:

> 사용자: "이 이슈 원인 확인해줘 (코드/DB/웹 다 봐)"
> → Claude가 본 앱의 도구로 차례로 git diff 조회 → DB 쿼리 실행 → 웹 콘솔/DOM 조회 → "OO이 원인입니다" 결론

기존 Claude Code 사용 vs 본 앱:
- 기존: 사용자가 SQL 결과 복사·붙여넣기, 스크린샷 전달, 파일 경로 알려주기 등 **중계자 역할**
- 본 앱: Claude가 본 앱의 도구로 **직접 데이터 접근**. 사용자는 결과 확인만.

---

## 2. 통합 아키텍처

```
┌─────────────────────────── claude-dev-studio (Electron 앱) ───────────────────────────┐
│                                                                                       │
│  Renderer (React)                Main (Node.js)                                       │
│  ┌──────────────┐                ┌─────────────────────────────────────────────┐     │
│  │ ChatPanel    │ ◄── IPC ────► │ Claude Bridge (claude:start/send/stop)      │     │
│  │ WorkspacePanel│ ◄── IPC ───► │ DB/Git/Project IPC handlers                 │     │
│  │ uiStore      │ ◄── IPC ───► │ ui:setActiveTab handler                     │     │
│  └──────────────┘                │                                              │     │
│                                  │  ┌────────────────────────────────────────┐ │     │
│                                  │  │ Claude CLI (자식 프로세스, claude -p)  │ │     │
│                                  │  │  ↑↓ stdio                              │ │     │
│                                  │  │  ↑↓ MCP servers (.mcp.json):           │ │     │
│                                  │  │   • mysql-mcp (DB 직접)                │ │     │
│                                  │  │   • playwright-mcp (웹 inspect)        │ │     │
│                                  │  │   • claude-dev-studio-mcp ◄────┐       │ │     │
│                                  │  └────────────────────────────────│───────┘ │     │
│                                  │                                   │ stdio   │     │
│                                  │  ┌────────────────────────────────▼───────┐ │     │
│                                  │  │ MCP Server (UtilityProcess)            │ │     │
│                                  │  │  도구: app.* / db.* / git.* /          │ │     │
│                                  │  │       code.* / web.*                   │ │     │
│                                  │  │  ↑↓ MessageChannelMain                 │ │     │
│                                  │  └────────────────────────────────────────┘ │     │
│                                  └─────────────────────────────────────────────┘     │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

핵심:
- **외부 MCP 서버** (mysql-mcp, playwright-mcp): Claude가 표준 MCP로 접근
- **본 앱 자체 MCP 서버** (claude-dev-studio-mcp): 본 앱의 GUI 상태/도구를 노출 (FR-12 신규)
- Claude CLI는 .mcp.json에 등록된 모든 MCP 서버를 인식하므로, 본 앱의 자체 서버도 똑같이 도구로 활용

---

## 3. claude-dev-studio MCP 서버 도구 목록

### 3.1 app.* — GUI 상태 조회/제어
| 도구 | 입력 | 출력 | 동작 |
|------|------|------|------|
| `app.get_state` | (없음) | `{ activeProjectId, activeTab, selectedConnection?, selectedFile? }` | 본 앱 현재 상태 |
| `app.set_active_tab` | `{ key: 'info'\|'db'\|'web'\|'mcp'\|'changes' }` | `{ ok }` | 사용자 화면을 해당 탭으로 전환 |
| `app.list_projects` | (없음) | `Project[]` | 등록된 모든 프로젝트 |

### 3.2 db.* — DB 직접 조작
| 도구 | 입력 | 출력 | 안전장치 |
|------|------|------|----------|
| `db.list_connections` | (없음) | `DbConnection[]` (활성 프로젝트의) | — |
| `db.list_tables` | `{ alias }` | `{ name, schema? }[]` | — |
| `db.get_columns` | `{ alias, table }` | `Column[]` | — |
| `db.execute_query` | `{ alias, sql, dryRun? }` | `{ rows, fields, executionTimeMs, classification }` | **자동 classify → critical/high면 사용자 확인 후 실행** (Phase 24) |
| `db.get_history` | `{ alias, limit? }` | `QueryHistoryEntry[]` | — |

### 3.3 git.* — 코드 변경 추적
| 도구 | 입력 | 출력 |
|------|------|------|
| `git.get_changed_files` | `{ ref? }` | `GitChangedFile[]` |
| `git.get_file_diff` | `{ filePath, ref? }` | `GitFileDiff` |
| `git.get_summary` | `{ ref? }` | `{ filesChanged, insertions, deletions }` |

### 3.4 code.* — 파일 읽기 (cwd 한정)
| 도구 | 입력 | 출력 |
|------|------|------|
| `code.read_file` | `{ filePath }` | `{ content, binary }` |
| `code.list_files` | (없음) | `string[]` |

### 3.5 web.* — 웹뷰어 제어 (Phase 23에서 Playwright 통합)
| 도구 | 입력 | 출력 |
|------|------|------|
| `web.navigate` | `{ url }` | `{ ok }` |
| `web.get_current_url` | (없음) | `{ url }` |
| `web.inspect_dom` | `{ selector }` | `{ html, attributes }` (Phase 23) |
| `web.get_console_logs` | (없음) | `LogEntry[]` (Phase 23) |
| `web.screenshot` | `{ fullPage? }` | `{ pngBase64 }` (Phase 23) |

---

## 4. 권한 흐름 (안전장치)

### 4.1 자동 승인 도구 (read-only)
- `app.get_state`, `db.list_*`, `db.get_*`, `git.*`, `code.read_file`, `code.list_files`, `web.get_current_url`
- Claude가 도구 호출 → 본 앱이 즉시 처리 → 결과 반환

### 4.2 사용자 확인 필요 도구
- `app.set_active_tab`: 자동 (UX 흐름. 거부할 일 거의 없음)
- `db.execute_query`:
  - safety classifier 결과 `safe`/`low`: 자동 실행
  - `medium`: 자동 실행 (단, 히스토리에 기록)
  - `high`: 사용자 확인 다이얼로그 → 승인 후 실행
  - `critical` + 운영(prod) DB: 폴더명/DB명 재입력 강제 + 승인
- `web.navigate`: 자동 (사용자가 보는 URL 변경. 단, 외부 도메인은 확인 검토)

---

## 5. 사용자 시나리오

### 5.1 DB 검증
> 사용자: "users 테이블에서 last_login이 NULL인 사용자 몇 명?"

→ Claude:
1. `db.list_connections` 호출 → 활성 연결 확인
2. `db.execute_query({ alias: 'devmysql', sql: 'SELECT COUNT(*) FROM users WHERE last_login IS NULL' })`
3. classifier: `safe` → 자동 실행
4. 결과를 사용자에게 답변 ("142명입니다.")

### 5.2 코드 + DB 통합 분석
> 사용자: "왜 로그인 후 대시보드가 안 뜨는지 확인해줘"

→ Claude:
1. `app.set_active_tab({ key: 'changes' })` (사용자에게 변경사항 보여주기)
2. `git.get_changed_files()` → 최근 변경 파일 확인
3. `code.read_file({ filePath: 'src/api/login.ts' })` → 로그인 로직 확인
4. `web.navigate({ url: 'http://localhost:3000/dashboard' })` (Phase 23)
5. `web.get_console_logs()` (Phase 23) → 콘솔 에러 확인
6. `db.execute_query({ alias, sql: 'SELECT * FROM session WHERE user_id = ...' })` → 세션 상태
7. 종합 결론: "X 함수의 토큰 만료 처리가 잘못되어..."

### 5.3 위험한 쿼리 시도
> 사용자: "오래된 로그 정리해줘"

→ Claude: `db.execute_query({ sql: 'DELETE FROM logs WHERE created_at < ...' })`
→ classifier: `high` → **본 앱 SafetyConfirmModal 띄움** → 사용자 승인 → 실행

---

## 6. 사전 조건

- Claude Code CLI 설치 + 인증 (FR-10)
- 본 앱 빌드된 MCP 서버 스크립트 (`code/dist/mcp-server.js`) 존재
- `.mcp.json`에 `claude-dev-studio` 항목 자동 등록됨
- (옵션) DB 연결 등록 시 mysql-mcp 자동 등록
- (Phase 23 이후) Playwright + Chrome 다운로드

---

## 7. 향후 확장 (v0.3+)

- **세션 영속화 + 도구 호출 기록**: Claude가 어떤 도구를 언제 호출했는지 타임라인
- **도구 권한 사용자 설정**: "이 프로젝트에서는 web.navigate 자동 승인" 등
- **다중 MCP 서버 dashboard**: MCP 대시보드에 본 앱 MCP 도구 목록 표시
- **워크플로우 매크로**: "코드+DB+웹 분석" 같은 슬래시 커맨드
- **AI 작업 로그**: 매 도구 호출을 SQLite에 영속화 → "지난 1시간 Claude가 한 일" 조회
