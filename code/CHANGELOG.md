# Changelog

## [0.1.0] - 2026-04-17 (Alpha)

### 추가된 기능
- **프로젝트 관리**: 생성/조회/수정/삭제, 코드 경로 연결, 메타데이터 기록
- **DB 연결 관리**: MySQL/MariaDB/PostgreSQL 드라이버, 연결 테스트, OS 키체인 비밀번호 저장
- **MCP 자동화**: .env/.mcp.json 자동 생성·갱신, 연결 변경 시 자동 동기화
- **내장 웹뷰어**: Electron `<webview>` 기반, 주소창/네비게이션/외부 열기
- **Claude Code 채팅**: CLI spawn, stdin/stdout 스트리밍, 프로젝트별 독립 세션
- **DB 뷰어 L1**: 테이블 트리/구조/SQL 에디터/결과 테이블
- **DB 뷰어 L2**: Claude 쿼리 히스토리 (시간순, 성공/실패, 영향 행)
- **안전장치**: SQL 위험도 5단계 분류, 드라이런 SQL 생성, 읽기전용 차단
- **상태 진단**: 구성요소별 상태 확인 (코드경로/DB/CLI/URL), 해결 방법 안내
- **다국어**: 한국어/영어 리소스 (react-i18next)
- **3-컬럼 레이아웃**: 프로젝트 목록 | 작업 영역 (4탭) | Claude 채팅, 리사이즈 가능

### 기술 스택
- Electron 30 + React 18 + TypeScript 5
- SQLite (better-sqlite3) + keytar
- Tailwind CSS + shadcn/ui 기반
- Zustand 상태 관리
- electron-vite 빌드
- Vitest 단위 테스트 (9건)

### 알려진 제한
- Oracle 드라이버 미구현 (v0.2 예정)
- UI 텍스트의 i18n 키 전환 점진적 적용 필요
- 패키징(.exe) 실제 빌드 미검증 (electron-builder 설정만 완료)
- CSS 리팩토링 예정 (Tailwind @apply 기반 컴포넌트 클래스 추출)
