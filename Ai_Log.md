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

### v0.2 Beta — Claude 연동 (기획 완료, 구현 대기)
2. **Phase 16 구현**: `claude/auth.ts` + `installer/claudeInstaller.ts` + MCP 대시보드 진단 카드
3. **Phase 17 구현**: 전역 설정 모달 + Claude 탭 + 온보딩 화면 + ChatPanel 인증 차단
4. **Phase 18 구현**: ChatPanel 메시지 송수신 후 `claude_messages` 저장 + 프로젝트 활성화 시 복원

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

> **이 문서는 매 작업 세션 종료 시 업데이트합니다.**
> 마지막 업데이트: 2026-04-17 (Claude 연결 기획 수립 후속)
