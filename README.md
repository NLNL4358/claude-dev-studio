# claude-dev-studio

> Claude Code를 활용한 개발·디버깅 자동화를 위한 데스크톱 통합 관리 도구

## 상태

🚧 **기획/초기 구현 단계** — v0.1.0 Alpha 작업 중

## 주요 기능 (계획)

- 프로젝트 통합 관리 (메타정보, 코드 폴더 연결)
- DB 연결 관리 + MCP 자동화 (MySQL / MariaDB / PostgreSQL / Oracle)
- 내장 웹뷰어 (Claude가 직접 웹 화면 확인)
- Claude Code 상시 채팅 (오른쪽 고정 패널)
- 내장 DB 뷰어 + Claude 쿼리 히스토리
- 파괴적 쿼리 안전장치

## 아키텍처

- Electron + React + TypeScript
- 데이터: SQLite (better-sqlite3)
- 비밀번호 보관: OS 키체인 (keytar)
- UI: Tailwind + shadcn/ui
- 상태 관리: Zustand

## 프로젝트 구조

```
<repo 루트>/
├── CLAUDE.md          # Claude Code 운영 규칙 (필독)
├── README.md          # 이 파일
├── .gitignore
├── 기획문서/          # 모든 기획/설계/의사결정 문서 (.md) + 와이어프레임
└── code/              # 앱 코드 일체
    ├── package.json
    ├── tsconfig*.json
    ├── electron.vite.config.ts
    └── src/
        ├── main/      # Electron Main 프로세스
        ├── preload/   # Preload 스크립트
        ├── renderer/  # React UI
        └── shared/    # Main ↔ Renderer 공유 타입
```

**실행 명령은 반드시 `code/` 폴더에서**:
```bash
cd code
npm install
npm run dev       # 개발 서버 실행 (Electron 창 뜸)
npm run build     # 프로덕션 빌드
npm run typecheck # 타입 체크
```

## 문서

- [기획 개요](./기획문서/00-프로젝트_개요.md)
- [요구사항](./기획문서/01-요구사항.md)
- [기술 아키텍처](./기획문서/02-기술_아키텍처.md)
- [UI 설계](./기획문서/03-UI_설계.md)
- [기능 상세](./기획문서/04-기능상세/)
- [로드맵](./기획문서/05-로드맵.md)
- [의사결정 기록](./기획문서/06-의사결정/)
- [에이전트 오케스트레이션](./기획문서/08-에이전트_오케스트레이션.md)

## 개발 환경 요구사항

- Node.js 20 LTS 이상
- Claude Code CLI 사전 설치
- Windows 10/11 (64bit) — 초기 타겟

## 라이선스

미정 (v1.0 이전 결정)
