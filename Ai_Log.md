# AI 작업 로그 — claude-dev-studio

> 이 문서는 **다음 Claude 세션에서 작업을 이어가기 위한 맥락 기록**입니다.
> 새 Claude 세션을 시작할 때 이 문서를 먼저 읽히면 이전 작업을 그대로 이어갈 수 있습니다.

---

## 프로젝트 기본 정보

- **프로젝트명**: claude-dev-studio
- **목적**: Claude Code를 활용한 개발·디버깅 자동화를 위한 데스크톱 통합 관리 도구
- **기술 스택**: Electron 30 + React 18 + TypeScript 5 + SQLite + Tailwind + Zustand
- **폴더 구조 규칙**: 코드는 `code/`, 문서는 `기획문서/`, 이 파일은 루트
- **git 태그**: `v0.1.0` (Alpha)

## 현재 상태 (2026-04-17 후속 작업)

### 완료된 Phase (15/15) — v0.1 Alpha 동일

(이전 로그와 동일. v0.1.0 Alpha 릴리스 완료 상태)

### 이번 세션(2026-04-17 후속) 작업 요약

#### 1. CSS 리팩토링 (Tailwind → @apply 컴포넌트 클래스)
- `code/src/renderer/src/styles/components.css` 신규 — `.btn-*`, `.input-*`, `.modal-*`, `.badge-*`, `.tab-button*`, `.project-item*`, `.message-bubble-*` 등 컴포넌트 클래스 정의
- `postcss-import` 설치 (devDep) + `postcss.config.js` 플러그인 순서: `postcss-import` → `tailwindcss` → `autoprefixer`
- `index.css` 맨 위에 `@import './styles/components.css';` (postcss-import가 inline 펼침)
- 컴포넌트 8개 (workspaces 4 + panels 3 + layout 1)에서 인라인 Tailwind 약 30+곳을 컴포넌트 클래스로 치환
- **함정 메모** (시행착오):
  - components.css를 main.tsx에서 별도 import하면 PostCSS가 독립 처리 → @layer/@apply 인식 실패. **반드시 index.css의 @import로 들어가야 함**
  - `@apply group`은 금지 (group은 @apply 안에서 사용 불가, 직접 className으로만 부여 가능)
  - 자체 정의 클래스를 `@apply`로 참조(`@apply btn`)하는 패턴은 불안정해서 결국 모두 풀어 작성

#### 2. DB 연결 추가 모달 UI 구현 (Phase 7의 미완성 부분)
- `code/src/renderer/src/stores/connectionStore.ts` 신규 — Zustand store
  - **무한 setState 루프 함정**: `selectConnections(projectId)`가 매 렌더마다 새 빈 배열 `[]`을 반환하면 Zustand가 변경 감지 → 무한 리렌더. 모듈 레벨 `EMPTY_CONNECTIONS = []` 상수로 안정화 필수
- `code/src/renderer/src/components/ConnectionFormModal.tsx` 신규 — 알리아스/드라이버/호스트/포트/유저/비번/DB명/환경/접근모드 입력 + [연결 테스트]/[저장]
- `code/src/renderer/src/workspaces/ProjectInfoView.tsx` 갱신 — "Phase 7에서 구현됩니다" 자리표시 제거, DB 연결 목록 + [추가] 버튼 + 삭제 통합
- `code/src/renderer/src/components/ErrorBoundary.tsx` 신규 — JS 런타임 에러를 화면에 빨간 글씨로 노출 (디버깅 보조)

#### 3. Claude 연결 기획 수립 (v0.2 Beta)
사용자와 합의: 구독 OAuth 주(主) + API 키 보조 / CLI 자동 설치 버튼 / 메시지 영속화 v0.2 / 새 문서 분리

#### 4. 프로젝트 포지셔닝 재정립 + 코드 변경 뷰어 기획 (v0.2 Beta)
시장 조사(Cursor $30~60B, Replit $9B, Claude Code 급상승) 후 사용자와 합의:
- **VSCode 풀 이식 영구 비목표** — 1인 개발 비현실, Cursor와 정면충돌 회피
- **read-only 코드 diff 뷰어 추가** — git diff + Monaco DiffEditor (read-only)
- **포지션 재정립**: "Claude Code가 한 일(DB·코드)을 사람이 즉시 검증·롤백할 수 있는 데스크톱 워크스페이스" — IDE 대체가 아닌 **IDE 옆에 두는 검증·운영 콘솔**
- DB 안전장치 + 코드 안전장치 = **통합 안전 콘셉트** (본 앱의 핵심 차별점)

**작성·갱신한 기획문서 (8개)**:
- `기획문서/04-기능상세/코드_변경_뷰어.md` — **신규**, §1~§10 (목적·사전조건·추적 메커니즘·UI·롤백·안전장치·외부 IDE 연동·성능·데이터모델·오픈이슈)
- `기획문서/06-의사결정/0006-code-diff-viewer.md` — **신규 ADR** (git diff + Monaco DiffEditor + read-only)
- `기획문서/00-프로젝트_개요.md` — §1 한 줄 포지션 재정립, §5 핵심 가치(IDE 안 바꿈), §6 주요 기능에 코드 변경 뷰어 + Claude 연결 진단 추가, §7 비목표 풀 IDE 영구 배제 명시, §8 Beta 체크리스트 갱신
- `기획문서/01-요구사항.md` — **FR-11 신설 (11.1~11.10)**, MoSCoW Beta에 FR-11 추가, 추적성 매트릭스 보강
- `기획문서/03-UI_설계.md` — §3.2 탭에 "변경사항" 추가, §4.7 변경사항 뷰 신규 (와이어프레임 포함)
- `기획문서/05-로드맵.md` — Phase 19/20 신규 (코드 변경 뷰어 + 롤백·외부 IDE 연동), 마일스톤·병렬성 갱신
- `기획문서/04-기능상세/README.md` — 코드_변경_뷰어.md 인덱스 추가
- `기획문서/06-의사결정/README.md` — ADR-0006 인덱스 추가

**작성·갱신한 기획문서 (7개)**:
- `기획문서/04-기능상세/Claude_연결.md` — **신규**, §1~§10 (목적/통합모드/인증전략/검증흐름/설치자동화/UI/오류매트릭스/메시지영속화/보안/확장)
- `기획문서/06-의사결정/0005-claude-auth-strategy.md` — **신규 ADR** (구독 OAuth + API 키 둘 다 CLI에 위임)
- `기획문서/04-기능상세/README.md` — Claude_연결.md 인덱스 추가
- `기획문서/06-의사결정/README.md` — ADR-0005 인덱스 추가
- `기획문서/01-요구사항.md` — **FR-10 신규 (10.1~10.9)**, NFR-2 보안 보강, C-5 수정, 외부의존성 갱신, MoSCoW Beta에 FR-10 포함, 추적성 매트릭스 보강
- `기획문서/03-UI_설계.md` — §4.4 MCP 대시보드에 Claude CLI 진단 카드 추가, **§4.5 전역 설정 모달**, **§4.6 온보딩 화면**, **§6.4 Claude 첫 연결 플로우**, §8.1 토큰에 auth-* 색상 추가
- `기획문서/04-기능상세/Claude_채팅.md` — §2.2 v0.2 복원 흐름, §4 v0.2 구현 단계 명시, **§10 신규 — 오류 처리 및 복구**
- `기획문서/05-로드맵.md` — **Phase 16/17/18 신규 (Claude 연결 진단·자동 설치 / 인증 UI·온보딩 / 메시지 영속화)**
- `기획문서/06-의사결정/0004-claude-cli-integration.md` — 호환성 체크리스트 보강, ADR-0005 참조 추가, 자동 설치 흐름 반영

### 주요 파일 구조 (변경분)

```
<루트>/
├── 기획문서/
│   ├── 04-기능상세/
│   │   └── Claude_연결.md         ← 신규
│   └── 06-의사결정/
│       └── 0005-claude-auth-strategy.md  ← 신규
└── code/src/renderer/src/
    ├── components/
    │   ├── ConnectionFormModal.tsx  ← 신규
    │   └── ErrorBoundary.tsx        ← 신규
    ├── stores/
    │   └── connectionStore.ts       ← 신규
    └── styles/
        └── components.css           ← 신규 (Tailwind @apply 컴포넌트 클래스)
```

## 다음 작업 후보 (우선순위 순)

### 즉시 (커밋 권장)
1. **이번 세션 변경사항 커밋**: CSS 리팩토링 + DB 연결 모달 + Claude 기획 (분리 권장)

### v0.2 Beta (기획 완료, 구현 대기) — 두 라인은 상호 독립, 병렬 가능

**라인 A — Claude 연동 (FR-10)**
2. **Phase 16 구현**: `claude/auth.ts` + `installer/claudeInstaller.ts` + MCP 대시보드 진단 카드
3. **Phase 17 구현**: 전역 설정 모달 + Claude 탭 + 온보딩 화면 + ChatPanel 인증 차단
4. **Phase 18 구현**: ChatPanel 메시지 송수신 후 `claude_messages` 저장 + 프로젝트 활성화 시 복원

**라인 B — 코드 변경 뷰어 (FR-11)**
5. **Phase 19 구현**: `git/gitService.ts` + Monaco DiffEditor + 중앙 "변경사항" 탭 (read-only)
6. **Phase 20 구현**: 파일 단위 롤백 + 운영 브랜치 보호 + 외부 IDE 연동 (`code`/`cursor` spawn)

### 보류
5. **실제 MySQL 연결 테스트**: dev 서버에서 모달로 직접 입력 (사용자 자격증명 필요)

### 그 외
6. **i18n 텍스트 전환**: 하드코딩 한국어 → useTranslation()
7. **확인 다이얼로그 UI**: 안전장치 분류기는 있으나 UI 미구현
8. **`npm run dist:win` 검증**: 실제 .exe 빌드 (release/ 폴더 생성)

## 사용자 선호도 (기억해야 할 것)

- **CSS 스타일**: 인라인 Tailwind 비선호. CSS 파일 분리 + @apply + 컴포넌트화 선호. 전역 공통 CSS(reset/index) 활용 선호. **components.css는 별도 파일로 유지 (index.css와 합치는 것은 거부)**
- **권한 확인**: "묻지 말고 그냥 진행해" — auto-mode 활성화 상태. tool call 실행 전 승인 요청하지 말 것.
- **작업 스타일**: "멈추지 말 것" — 보고만 하고 tool call 안 하면 멈춘 것과 동일.
- **자기 검증**: 코드 작성 후 잠재 에러 패턴(Tailwind `@apply` 금지 utility, Zustand selector 식별성 등)을 사전에 더블 체크. 사용자가 같은 에러를 두 번 보면 화남.
- **사용자 명시 없는 행동 금지**: dev 서버 재시작, taskkill 등 사용자가 시키지 않은 액션은 묻고 진행. "내 맘대로 진행하지 마"
- **폴더 정리**: 코드는 code/, 문서는 기획문서/. 루트에 코드 파일 두지 말 것.
- **운영 체계**: CLAUDE.md의 계층형 멀티에이전트 패턴 따름 (Direct/Flat/Full/Plan-First 모드).

## 알려진 이슈

1. **better-sqlite3 ABI 충돌**: Node.js 테스트 vs Electron 실행 시 바이너리가 다름.
   - 테스트: `npm run rebuild:node && npm test`
   - Electron: `npm run rebuild:electron && npm run dev`
   - **이번 세션에서 발생**: 이전 세션이 test로 끝나서 Electron 부팅 시 ABI 충돌. `npm run rebuild:electron`으로 해결.
2. **dev 서버 다중 인스턴스**: TaskStop 후에도 자식 electron 프로세스가 살아있어 5173 포트 점유 가능. 5174/5175로 fallback 동작은 함.
3. **LF/CRLF 경고**: Windows 환경. 기능 영향 없음.
4. **postcss.config.js 모듈 경고**: ESM/CJS 판별 경고. 동작 영향 없음.
5. **Vite 에러 오버레이가 화면 전체 덮음**: 빌드 에러 시 빈 화면처럼 보일 수 있음. PostCSS 에러는 dev 서버 출력 로그를 확인.

## 실행 명령 요약

```bash
cd code
npm install                  # 의존성 설치
npm run rebuild:electron     # Electron용 native rebuild (dev 시작 전 권장)
npm run dev                  # 개발 서버 + Electron 창
npm run build                # 프로덕션 빌드
npm run typecheck            # 타입 검사
npm run rebuild:node && npm test  # 단위 테스트 (Node 바이너리로 전환)
npm run dist:win             # Windows .exe 빌드 (미검증)
```

---

## 프로젝트 포지셔닝 (v0.2 기준 — 외부 공개 시 한 줄)

> "Claude Code가 한 일(DB·코드)을 사람이 즉시 검증·롤백할 수 있는 데스크톱 워크스페이스"

- IDE 대체 X (Cursor·VSCode 옆에 두는 검증·운영 콘솔)
- DB 안전장치(쿼리 분류·드라이런·읽기전용·히스토리) + 코드 안전장치(diff 뷰어·롤백) = 통합 안전 콘셉트
- Claude Code CLI 위임 (인증·MCP·메모리는 사용자 기존 자산 활용)

시장 조사 결과(2026-04 기준):
- Cursor $2B ARR / $30~60B 가치 — "AI IDE" 카테고리는 Cursor 점령 → 본 앱은 절대 같은 포지션 가지 말 것
- Claude Code(CLI) 전문 개발자 사이 1위 추월 중 — "Claude Code GUI" 시장은 Claudia가 선점, 본 앱은 DB·코드 안전장치로 차별
- 본 앱은 1인 PoC 가치 매우 높고, 외부 공개 시에도 "DB·코드 검증·롤백 통합 콘솔"이 차별점

---

> **이 문서는 매 작업 세션 종료 시 업데이트합니다.**
> 마지막 업데이트: 2026-04-21 (Phase 16-fix v2 + 17 + 18 + 21~24 완료 — Beta v0.2 기능 라인 거의 완성)

---

## 2026-04-21 세션 — Beta v0.2 핵심 Phase 일괄 완료

### 한 줄 요약
사용자 비전 "본 앱 안의 Claude가 본 앱의 GUI/탭/뷰어를 능동 제어하여 코드/DB/웹을 직접 검증" 인프라가 구현됨. Phase 16-fix v2 → 21 → 22 → 24 → 23 → 18 → 17 순서로 완료.

### 완료된 Phase

| Phase | 내용 | 커밋 |
|-------|------|------|
| 16-fix v2 | Claude CLI 옵션 quoting 해결 (stream-json + stdin + --append-system-prompt-file) | ad78c2d |
| 21 | 자체 MCP 서버 (HTTP 브리지 방식 — Claude가 spawn하는 mcp-server.js와 main이 localhost+토큰으로 통신) | 3f6760a |
| 22 | uiStore + 탭 외부 제어 (`app_set_active_tab` 도구) | b244f9c |
| 24 | DB 안전장치 백엔드 강제 + SafetyConfirmModal (critical/high 자동 차단, prod는 medium도 + DB명 재입력 강제) | f8b2459 |
| 23 | Playwright MCP (--headless, 버전 고정, npx warmup) + web.set_viewport_width/navigate/get_current_url + 폼팩터 토글 (360~1920 + Fit/1:1 모드) | 35c448d |
| 18 | 메시지 영속화 (claude_messages 테이블 활용 — sessionRepo.ensureSession + appendMessage, 프로젝트 활성화 시 자동 로드) | 47be77e |
| 17 | Claude API 키 keytar 저장 (`anthropic-api-key` account) + SettingsModal + ClaudeSession env 주입 | (이번) |

### 주요 결정 / 함정
- **MCP 통신**: 처음에 utilityProcess.fork로 시도했으나 Claude는 `.mcp.json` 보고 별도 spawn하므로 별 인스턴스 → parentPort 없음 에러. **localhost HTTP + X-Bridge-Token** 방식으로 재설계.
- **`.mcp.json` PORT/TOKEN 매번 다름**: claude:start 시 자동 재생성 (`writeConfigFiles` 호출).
- **Playwright 첫 호출 30~60초**: `playwrightWarmup.ts`로 앱 시작 시 백그라운드 npx 캐시 + 버전 고정으로 latest 조회 절약.
- **탭 전환 시 state 초기화**: 모든 탭 항상 mount + visibility 토글로 보존 (webview browsing context, SQL 에디터, 결과 등).
- **프로젝트 전환 시 state 초기화**: 의도적으로 안 함 (사용자 동의: 너무 깊은 UX 불필요).
- **API 키 형식 검증**: `sk-` prefix만 가벼운 검증 (Anthropic 키는 `sk-ant-...`).

### UX 개선
- **textarea 클릭 → 자동 세션 시작** (▶ 버튼 누를 필요 없음).
- **웹뷰어 폼팩터 셀렉트** (📱 360 / 📱 414 / 📲 768 / 💻 1280 / 🖥 1920) + Fit/1:1 토글 + 축소 비율 배지.
- **DB 뷰어**: Claude의 SQL 실행 결과를 자동 반영 (탭 전환 + SQL 에디터/결과 자동 갱신).
- **토큰 사용량**: 채팅 인디케이터에 "마지막 in/out · 누적 in/out" 실시간 표시 (stream-json result usage 파싱).
- **루트 정리**: 잘못 만들어진 root package.json/lock/node_modules 삭제 (코드는 `code/`만, 루트엔 git만).

### Beta v0.2 남은 항목
- 프로젝트 전환 시 per-project state 보존 (본 세션에서 "포기" 결정)
- 토큰 사용량 최적화 (시스템 프롬프트 슬림화)
- 통합 검증 시나리오 ("이 이슈 원인 (코드/DB/웹) 다 봐줘") 테스트
- v1.0: Phase 13~15 (안정화/패키징/배포)

### 실행 환경 메모
- main 빌드 entries: `index` + `mcp-server` (electron.vite.config.ts)
- MCP HTTP 브리지: 부팅 시 자동 시작, 포트 OS 자동 할당, 토큰 매번 새로 생성
- Playwright MCP: 버전 0.0.70 고정, --headless, warmup으로 npx 캐시
- API 키: keytar service `claude-dev-studio`, account `anthropic-api-key`

---

## 2026-04-22 세션 — Claude 세션 공유 fix + Phase 25-A 로그 뷰어

### 한 줄 요약
상사 시연 피드백("Claude 세션 헛돌아 토큰 낭비, 포지셔닝 모호") 대응:
1. Claude 세션 공유 fix — `continuePrevious: true`로 cwd `.claude/` 세션 이어받음 (터미널 ↔ 본 앱 공유, 토큰 낭비 제거)
2. Phase 25-A 로그 뷰어 (로컬 파일 tail) — DB 연결 패턴 풀 미러링으로 새 도메인 추가
3. 기획문서에 "본 앱 = Claude Code CLI wrapping" 명시 (모델 직접 호출 X)

### 결정사항 / 의도
- **포지셔닝**: "비개발자 + 신입 개발자용 검증·운영 콘솔" (VSCode 이식·풀 IDE 방향은 함정 — 폐기)
- **Claude Code 의존 명시**: README/00-개요/02-아키텍처에 추가 — 본 앱은 `@anthropic-ai/claude-code` CLI를 spawn해서 wrapping
- **로그 뷰어 첫 단계**: 로컬 파일만 (Phase 25-A). SSH/Loki/Kibana/Docker/k8s/EventLog는 모달 셀렉트에 disabled 옵션으로 미리 노출 (사용자 기대 관리)

### Phase 25-A 구현 (로그 뷰어)

**핵심 시나리오**: "운영 카탈리나 로그에서 5분 전부터 500 에러 나는데 원인 봐줘" → Claude가 `log_search('catalina', 'ERROR', 5min)` → 스택트레이스 분석

**아키텍처** (DB 연결 패턴 그대로 미러링):
| 영역 | 파일 |
|------|------|
| 마이그레이션 | `db/migrations/002_log_sources.sql` |
| 타입 | `shared/types.ts` (LogSource·LogEntry·LogTestResult·LogSourceType) |
| Repo | `db/repos/logSourceRepo.ts` |
| 자동 감지 | `main/log/patternDetector.ts` (ISO/Tomcat/syslog/nginx 타임스탬프 + 레벨 + 멀티라인) |
| 파일 watcher | `main/log/logWatcher.ts` (fs.watch + 5초 polling fallback + readline + truncate + startSeq) |
| 서비스 | `main/log/logService.ts` (다중 구독자 + 디스크 backlog + tail/search/getAround/test) |
| IPC | `ipc/logHandlers.ts` (11개 채널) |
| Preload | `window.api.log.{list, get, create, update, delete, test, tail, search, getAround, subscribe, unsubscribe, onStream, onError}` |
| Store | `stores/logSourceStore.ts` (byProject + EMPTY_LOG_SOURCES 모듈 상수) |
| 모달 | `components/LogSourceFormModal.tsx` (소스 타입 셀렉트 + 연결 테스트 → 자동 감지 결과 표시) |
| 정보 탭 | `ProjectInfoView.tsx`에 "로그 소스" 섹션 추가 |
| 사이드 정리 | `ProjectListPanel.tsx`의 "로그 뷰어 (준비 중)" disabled 버튼 제거 |
| 탭 | `WorkspacePanel.tsx` DB↔웹 사이에 로그 뷰어 + `uiStore.TabKey += 'logs'` |
| 본체 뷰 | `workspaces/LogViewerView.tsx` (좌 소스 목록 / 우 라이브 + 필터/pause/autoscroll/clear) |
| MCP 도구 | `log_list_sources` / `log_tail` / `log_search` / `log_get_around` |
| 시스템 프롬프트 | `claude/contextBuilder.ts` "로그 분석 가이드" 추가 |

**해결된 함정**:
- **첫 구독 시 backlog 비어있던 문제**: `subscribe` 시 디스크에서 마지막 200줄 읽어 채움 (LogWatcher startSeq로 seq 시드)
- **메모장 저장이 안 잡히던 문제**: fs.watch는 메모장의 rename 패턴을 못 잡음 → 5초 polling fallback 추가 (CPU 0.001% 미만)
- **소스 타입 미래 확장 노출**: 모달 셀렉트에 SSH/Loki/Kibana/Docker/k8s/EventLog 옵션을 disabled "곧 지원"으로 미리 표시 → 사용자 기대 관리

**자동 감지 패턴** (사용자 정규식 입력 X):
- 타임스탬프: ISO 8601 / Tomcat / syslog / nginx
- 레벨: 대괄호 [ERROR] / 콜론 ERROR: / key=value
- 멀티라인 병합: 공백/탭 시작, `at xxx`, `Caused by:` 등 스택트레이스

### Beta v0.2 남은 항목
- Phase 25-C: HTTP/Loki/Kibana
- 톰캣 Eclipse Console → 파일 출력 가이드 추가 (`log4j2.xml` 절대 경로 변경법)
- 또는 본 앱 직접 프로세스 spawn + stdout 캡처 기능 (Phase 25-D)
- v1.0: Phase 13~15 (안정화/패키징/배포)

### 실행 환경 메모 (갱신)
- 신규 폴더: `code/src/main/log/` (logWatcher + logService + patternDetector)
- 새 npm 의존성 없음 (fs/readline/path 모두 Node 내장)
- LogWatcher: fs.watch + 5초 polling 이중 감지 (메모장 rename 패턴 안전망)
- 모든 로그 도구는 읽기 전용 — write/append/delete 절대 없음

---

## 2026-04-23 세션 — Phase 25-B SSH + Phase 25-B-folder 폴더 모델 재설계

### 한 줄 요약
운영 톰캣 시연 → "단일 파일" 모델이 회전·다중 파일 환경에 맞지 않음 발견. **로그 연결 = 폴더** 모델로 재설계 (DB 인스턴스 → 안에 여러 테이블 패턴과 동일).

### 결정사항 / 의도
- **로그 연결 = 폴더 1개** (1단계, 서브폴더 없음). 폴더 안 여러 파일을 한 곳에서 본다 — 톰캣 catalina.YYYY-MM-DD.log 매일 회전 자연 해결.
- **활성 파일은 DB에 저장 안 함** — 사용자가 매번 좌측에서 클릭 (DB 뷰어가 활성 테이블을 저장 안 하는 것과 동일).
- **포함할 파일 패턴** 모달 입력 (`*.log,*.txt,catalina.*` 등 콤마 분리 simple glob). 빈 = 모든 파일. 노이즈 제거용.
- **UI = DB 뷰어 패턴**: 상단 활성 연결 셀렉트 + 좌측 파일 목록(mtime 내림차순+검색+🆕 배지) + 우측 활성 파일 라이브 tail.
- **SSH 폴더 감지**: 5초 ls polling (`ls -la --time-style=+%s`). inotifywait는 v2 검토.
- **활성 파일 라이브**: 기존 `LogWatcher` / `LogSshWatcher` 그대로 재사용 — "어떤 파일을 tail할지"가 사용자 선택으로 바뀜.
- **마이그레이션 없음** — 옛 단일 파일 등록(1~2건)은 사용자 재등록.

### 완성 작업

| 영역 | 파일 |
|------|------|
| 마이그레이션 | `db/migrations/004_log_sources_folder.sql` (folder_path/remote_folder_path/file_pattern 컬럼 추가) |
| 타입 | `shared/types.ts` LogSource에 폴더 필드 + LogFile 신규 + LogTestResult.files/previewFile |
| Repo | `db/repos/logSourceRepo.ts` 새 컬럼 CRUD |
| 로컬 폴더 watcher | `main/log/folderWatcher.ts` (fs.watch + 5초 polling + diff 스냅샷 + 'files' emit) |
| SSH 폴더 watcher | `main/log/sshFolderWatcher.ts` (ssh2 + 5초 polling + ls 파싱 + 자동 재연결) + `sshTestFolder()` |
| 파일 패턴 매칭 | `main/log/filePattern.ts` (콤마 분리 simple glob → regex, `*` `?` 만) |
| 서비스 | `main/log/logService.ts` 전면 리팩토링 — 폴더 구독(subscribeFolder) + 파일 구독(subscribeFile) 분리, 활성 파일 키 `${sourceId}::${fileName}` |
| IPC | `ipc/logHandlers.ts` 13개 채널 (log:list-files / log:subscribe-file 신규, 기존 채널에 fileName 인자 추가) |
| Preload | `window.api.log.{listFiles, subscribeFile, unsubscribeFile, onFolderChanged}` 신규, 기존 stream/error 시그니처에 fileName |
| Store | `stores/logSourceStore.ts` (testSsh 시그니처: remotePath → remoteFolder + filePattern) |
| 모달 | `components/LogSourceFormModal.tsx` (folderPath/remoteFolderPath/filePattern 입력, [연결 테스트] → 폴더 안 파일 목록 + 가장 최근 파일 미리보기) |
| 정보 탭 | `ProjectInfoView.tsx` 로그 연결 표시 (folderPath + 파일 패턴) |
| 본체 뷰 | `workspaces/LogViewerView.tsx` 전면 재구조 — 상단 연결 셀렉트, 좌측 파일 목록(mtime+🆕), 우측 활성 파일 라이브 |
| MCP 도구 | `log_list_files` 신규 + `log_tail/search/get_around`에 `fileName` 인자 |
| 시스템 프롬프트 | `claude/contextBuilder.ts` "폴더 안 파일 중 mtime 최신 선택" 가이드로 갱신 |

### 핵심 함정 / 결정 메모

- **활성 파일 식별**: 옛 ActiveStream은 sourceId 1개 키였음 → fileStreams Map 키를 `${sourceId}::${fileName}`로 바꾸고 broadcast에 fileName 동봉. preload onError는 폴더 에러(2-arg)와 파일 에러(3-arg)를 둘 다 받게 호환.
- **fileName 검증**: `validateFileName()`로 path traversal 차단 (`/`, `\`, `..` 금지). 호출부는 LogService 안에서 일관 적용.
- **SSH 단발 tail 안 함**: `tailFile()`가 SSH면 throw — 매번 SSH 연결+exec 비용 큼. Claude 도구가 활성 파일 분석 시 미리 subscribe한 backlog 활용 권장 (또는 v2에서 SSH 단발 캐시).
- **dropSource 정리 보강**: 소스 삭제·업데이트 시 폴더 sub + sourceId 매칭 모든 fileStream 일괄 정리. 기존엔 단일 stream만 close했음.
- **파일 패턴 디폴트 `*.log`**: 톰캣/일반 서버 99% 케이스 커버. 빈 칸 = 전체 (예외 케이스).
- **🆕 배지**: 새 파일 등장 시 30초 동안 좌측에 표시. 5초마다 만료 정리.

### 검증 시나리오 (다음 세션 첫 작업)

1. **로컬 폴더**: `D:\temp\test-logs\` 만들고 a.log/b.log 채움 → [+ 연결 추가] → 폴더 모드 → 패턴 `*.log` → [연결 테스트] = 파일 2개 + 가장 최근 미리보기 → 저장 → 로그 뷰어에서 좌측 트리 + 우측 라이브
2. **새 파일 감지**: PowerShell로 c.log 새로 만들기 → 좌측에 즉시 등장 + 🆕
3. **SSH 폴더**: 옛 SSH 단일 파일 등록 [삭제] → 새 등록 (`/opt/tomcat/logs` + 패턴 `*.log,*.txt`) → [연결 테스트] = catalina.* / access_log.* / manager.* 목록 → 가장 최근 catalina 클릭 → 우측 라이브
4. **Claude MCP**: "운영 톰캣 폴더에 파일 뭐 있어?" → log_list_files → "오늘 catalina ERROR 찾아줘" → log_list_files → 가장 최근 mtime → log_search
5. **자동 회전 (자정)**: 새 catalina 파일 자동 등장 + Claude가 log_list_files로 최신 파일 자동 선택

### 비범위 (이번 plan에서 안 함)
- 서브폴더 재귀 (1단계만)
- 자동 활성 파일 전환 (회전 시 — 사용자가 좌측 새 파일 클릭)
- inotifywait 기반 SSH 실시간 감지 (polling만)
- 복잡한 glob (`**`, `[abc]`, `{a,b}`)
- 숨김 파일 표시 토글
- 다중 활성 파일 (한 번에 여러 파일 라이브 합치기)
- 옛 file_path/remote_file_path 컬럼 drop (스키마 정리는 v2)

### 실행 환경 메모 (갱신)
- 신규 파일: `main/log/folderWatcher.ts`, `main/log/sshFolderWatcher.ts`, `main/log/filePattern.ts`, `db/migrations/004_log_sources_folder.sql`
- typecheck 통과 (node + web 양쪽). lint 미실행 (시간 소모) — 다음 세션에서 가능.
- 새 npm 의존성 없음 (ssh2는 25-B에서 이미 추가).
- IPC 채널 추가: `log:list-files` `log:subscribe-file` `log:unsubscribe-file` `log:folder-changed`
- IPC 채널 의미 변경: `log:subscribe`(폴더 구독, backlog=LogFile[]), `log:tail/search/get-around`(fileName 인자)
- MCP 도구 추가: `log_list_files`. 기존 `log_tail/search/get_around`에 fileName 인자
- 활성 파일 1개당 watcher 1개 (다중 윈도우는 참조 카운트). 폴더 watcher도 동일.

