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

## 현재 상태 (2026-04-17)

### 완료된 Phase (15/15)

| Phase | 커밋 해시 | 핵심 내용 |
|-------|----------|----------|
| 1+2 | 9a17816 | 기획문서 17개 + git 초기화 |
| 3 | 7c1c888 | Electron + React + TS 스캐폴딩 |
| 4 | ac4f198 | 3-컬럼 레이아웃 + Tailwind |
| 5 | f016320 | SQLite + Repo 5개 + 단위 테스트 9건 |
| 6 | a6484be | 프로젝트 CRUD (IPC + Zustand + UI) |
| 7 | 5e9e730 | DB 연결 관리 + MCP 자동화 (keytar, mysql2, pg, configWriter) |
| 8 | 67b6d9e | 내장 웹뷰어 (`<webview>`) |
| 9 | 7aa2897 | Claude Code 채팅 (CLI spawn + stdin/stdout) |
| 10 | 58af7cb | DB 뷰어 L1(테이블/쿼리) + L2(히스토리) |
| 11 | cb02e52 | 안전장치 (SQL 5단계 분류 + 드라이런 + 읽기전용 차단) |
| 12 | 9873dd4 | 상태 진단 UI (MCP 대시보드) |
| 13 | aa740c6 | 다국어 (한/영, react-i18next) |
| 14 | 4202bcd | 패키징 설정 (electron-builder.yml) |
| 15 | a1a4e32 | v0.1.0 Alpha — CHANGELOG |

### 주요 파일 구조

```
<루트>/
├── CLAUDE.md               # Claude 운영 규칙 (계층형 멀티에이전트 + 폴더 규칙)
├── Ai_Log.md               # 이 파일 (AI 작업 로그)
├── README.md
├── .gitignore
├── 기획문서/               # 기획 산출물 전체
│   ├── 00-프로젝트_개요.md
│   ├── 01-요구사항.md       # FR-1~9, NFR-1~6
│   ├── 02-기술_아키텍처.md  # 아키텍처, 데이터 모델, 모듈 구조
│   ├── 03-UI_설계.md        # 3-컬럼 레이아웃, 뷰별 와이어프레임
│   ├── 04-기능상세/         # DB연결, Claude채팅, 안전장치 상세
│   ├── 05-로드맵.md         # 15-Phase (전체 완료)
│   ├── 06-의사결정/         # ADR 4건 (Electron, Tailwind, SQLite, CLI통합)
│   ├── 07-변경이력.md
│   └── 08-에이전트_오케스트레이션.md
└── code/                    # 앱 소스코드 일체
    ├── package.json
    ├── electron.vite.config.ts
    ├── electron-builder.yml
    ├── vitest.config.ts
    └── src/
        ├── main/            # Electron Main
        │   ├── index.ts     # 앱 진입점 (DB초기화 + IPC + createWindow)
        │   ├── db/          # SQLite 계층 (migrator, repos/)
        │   ├── drivers/     # DB 드라이버 (mysql, postgres, base, factory)
        │   ├── claude/      # CLI 세션 관리 (session, bridge)
        │   ├── ipc/         # IPC 핸들러 (project, connection, dbViewer, safety)
        │   ├── mcp/         # configWriter (.env/.mcp.json 생성)
        │   ├── safety/      # SQL 분류기 (classifier)
        │   └── security/    # keytar 비밀번호 래퍼
        ├── preload/         # contextBridge API 노출
        ├── renderer/        # React UI
        │   └── src/
        │       ├── layouts/     # MainLayout (3-컬럼)
        │       ├── panels/      # ProjectListPanel, WorkspacePanel, ChatPanel
        │       ├── workspaces/  # ProjectInfoView, DbViewerView, WebViewerView, McpDashboardView
        │       ├── stores/      # Zustand (projectStore)
        │       ├── i18n/        # ko.json, en.json
        │       └── lib/         # utils (cn)
        └── shared/          # 공유 타입 (types.ts)
```

## 다음 작업 후보 (우선순위 순)

### 즉시 필요
1. **폴더 이름 변경**: `새 폴더` → `claude-dev-studio` (Claude Code 종료 후 수동)
2. **CSS 리팩토링**: Tailwind 유틸리티 → @apply 기반 CSS 파일 분리 (사용자 선호)
3. **DB 연결 추가 UI**: ProjectInfoView에 연결 추가 모달 폼 구현
4. **실제 MySQL 연결 테스트**: 사용자의 개발 서버 정보로 실 동작 검증

### Beta 단계
5. **.exe 빌드 실행**: `npm run dist:win` 검증
6. **i18n 텍스트 전환**: 하드코딩 한국어 → useTranslation() 호출로 교체
7. **확인 다이얼로그 UI**: 안전장치 확인 다이얼로그 (현재 classifier만 있고 UI 미구현)
8. **세션 저장/복원**: Claude 대화 기록 SQLite 연동 (Repo는 있으나 UI 미연결)

### v1.0 단계
9. **Oracle 드라이버** (mcp-oracle)
10. **로깅 프레임워크** (winston 또는 pino)
11. **사용자 가이드** (docs/사용자가이드.md)
12. **라이선스/업데이트 체크**

## 사용자 선호도 (기억해야 할 것)

- **CSS 스타일**: 인라인 스타일 비선호. CSS 파일 분리 + @apply + 컴포넌트화 선호. 전역 공통 CSS(reset, index) 활용 선호.
- **권한 확인**: "묻지 말고 그냥 진행해" — auto-mode 활성화 상태. tool call 실행 전 승인 요청하지 말 것.
- **작업 스타일**: "멈추지 말 것" — 보고만 하고 tool call 안 하면 멈춘 것과 동일.
- **폴더 정리**: 코드는 code/, 문서는 기획문서/. 루트에 코드 파일 두지 말 것.
- **운영 체계**: CLAUDE.md의 계층형 멀티에이전트 패턴 따름 (Direct/Flat/Full/Plan-First 모드).

## 알려진 이슈

1. **better-sqlite3 ABI 충돌**: Node.js 테스트 vs Electron 실행 시 바이너리가 다름.
   - 테스트: `npm run rebuild:node && npm test`
   - Electron: `npm run rebuild:electron && npm run dev`
2. **LF/CRLF 경고**: Windows 환경. 기능 영향 없음.
3. **postcss.config.js 모듈 경고**: ESM/CJS 판별 경고. 동작 영향 없음.

## 실행 명령 요약

```bash
cd code
npm install                  # 의존성 설치
npm run rebuild:electron     # Electron용 native rebuild
npm run dev                  # 개발 서버 + Electron 창
npm run build                # 프로덕션 빌드
npm run typecheck            # 타입 검사
npm run rebuild:node && npm test  # 단위 테스트 (Node 바이너리로 전환)
npm run dist:win             # Windows .exe 빌드 (미검증)
```

---

> **이 문서는 매 작업 세션 종료 시 업데이트합니다.**
> 마지막 업데이트: 2026-04-17
