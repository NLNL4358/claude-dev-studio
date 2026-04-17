# ADR-0006: 코드 변경 추적 = git diff + Monaco DiffEditor (read-only viewer)

- **상태**: 수락됨
- **일자**: 2026-04-17
- **관련 섹션**: 04-기능상세/코드_변경_뷰어.md, 03-UI_설계.md (§4.7 변경사항 탭)
- **관련 ADR**: 0001 (Electron), 0004 (CLI 통합)

## 맥락

본 앱은 "Claude Code가 한 일(DB·코드)을 사람이 즉시 검증·롤백할 수 있는 데스크톱 워크스페이스"를 지향한다. 이미 DB에 대해서는 쿼리 히스토리(L2) + 안전장치(SQL 분류·드라이런·읽기전용)로 추적·롤백 흐름을 구현했다. 그러나 **코드에 대해서는 Claude가 어떤 파일을 어떻게 바꿨는지 앱 안에서 볼 방법이 없다** — 사용자가 별도 IDE/터미널에서 `git diff`를 쳐야 확인 가능.

이는 본 앱의 핵심 비전("사용자가 Claude와 외부 시스템 사이 중계자가 되지 않게 한다")의 코드 측면이 빠진 상태다. 따라서 **코드 변경 viewer**를 추가한다.

## 결정해야 할 것

1. **편집 가능한 IDE를 만들 것인가, 읽기 전용 viewer만 만들 것인가?**
2. **코드 변경 추적은 어떻게 할 것인가?**
3. **diff UI는 무엇으로 렌더링할 것인가?**

## 고려한 대안

### A. 풀 IDE (VSCode 수준 이식)
- 장점: 사용자가 본 앱 안에서 코드를 수정·디버깅까지 완결
- 단점:
  - VSCode 풀 기능(LSP·디버거·확장 마켓)은 1인 개발 비현실적 (수백 명 팀의 작품)
  - Cursor가 이미 카테고리 점령 ($30~60B 가치). 후발 주자 의미 없음
  - 본 앱의 정체성(Claude 보조 워크스페이스)이 흐려짐

### B. 단순 read-only diff viewer + git diff 통합 ← **선택**
- 장점:
  - 1인 개발 가능 범위 (2~3주)
  - 본 앱 비전("사람이 Claude 작업을 검증·롤백")과 정확히 일치
  - DB 안전장치와 같은 콘셉트로 통합 (코드 안전장치)
  - 사용자는 코드 작성/수정은 익숙한 IDE(VSCode/Cursor)에서, **검증·롤백만 본 앱에서**
- 단점:
  - 코드 작성 자체는 못 함 (본 앱의 의도된 범위 밖)

### C. 하이브리드: VSCode 외부 spawn + 본 앱은 메타데이터만
- 장점: 풀 IDE 기능 활용
- 단점:
  - 사용자 PC에 VSCode 설치 의존
  - 본 앱과 VSCode 사이 컨텍스트 분리 — 통합 가치 떨어짐
  - "Claude가 뭘 바꿨나" 한눈에 보는 게 본 목적인데 외부 도구 띄우면 흐름 깨짐

## 결정

**B**: 단순 read-only diff viewer를 본 앱 안에 내장. **git diff** 결과를 **Monaco DiffEditor**로 렌더링.

세부 결정:
1. **편집 비범위**: viewer는 read-only. 사용자가 수정하려면 외부 IDE 사용 (VSCode/Cursor 등)
2. **변경 추적 = git diff** (chokidar/CLI stdout 파싱 대신)
3. **diff UI = Monaco DiffEditor** (diff2html/자체 구현 대신)
4. **롤백 = git checkout / git reset** 위임 (자체 백업 시스템 구축 X)

## 결정 근거

### 왜 git diff인가
- **신뢰성**: git은 모든 개발자가 신뢰하는 변경 추적 시스템
- **Claude Code와 정합**: Claude Code 자체가 git을 활용 (커밋 작성, diff 파악 등)
- **롤백이 자연스러움**: `git checkout -- <file>`, `git reset` 등 표준 명령
- **chokidar 대비 가벼움**: 파일 시스템 감시는 큰 폴더에서 무겁고 메모리 비용 큼
- **CLI stdout 파싱 대비 안정**: Claude Code CLI 출력 포맷은 변경 가능성, git diff는 표준

### 왜 Monaco DiffEditor인가
- **사용자 친숙도**: VSCode·Cursor 사용자가 이미 익숙한 UX
- **재활용**: Monaco는 향후 read-only 코드 viewer에도 활용 가능 (단일 의존성으로 두 기능 커버)
- **diff2html 대비**: diff2html은 가벼우나 인터랙션 약함, syntax highlighting 한계
- **자체 구현 대비**: 시간 낭비

### 왜 read-only인가
- **본 앱의 정체성 보존**: "코드 작성"까지 들어가면 Cursor와 정면충돌, 1인 개발 비현실
- **포지셔닝 명확**: "Claude 작업 검증·롤백 콘솔" — IDE 대체가 아닌 **IDE 옆에 두는 안전 콘솔**
- **사용자 행동 패턴 일치**: 개발자는 IDE를 거의 안 바꿈. 본 앱이 IDE를 대체하면 인입 어려움. 보조 도구는 인입 쉬움

## 사전 조건

- 사용자의 코드 폴더가 **git repo**여야 함 (본 앱이 git 명령을 활용하므로)
- git이 시스템 PATH에 있어야 함 (Claude Code도 의존하므로 사실상 자동 충족)
- git repo가 아닌 폴더는 viewer가 비활성화되며 안내 메시지 표시 ("git init 후 사용 가능")

## 리스크 및 완화

| 리스크 | 완화 |
|-------|------|
| 사용자 폴더가 git repo가 아님 | viewer 비활성화 + "git init" 안내. 또는 chokidar 기반 fallback (v0.3+) |
| git submodule, worktree 등 복잡한 구조 | v0.2는 단일 repo만 지원. 복잡 케이스는 외부 IDE로 위임 안내 |
| 큰 diff 렌더링 성능 | Monaco는 대용량 파일 검증됨. 그래도 1000+ 라인 변경은 가상 스크롤 적용 |
| Claude가 git 외 작업 (예: 빌드 산출물 변경) | git diff는 추적된 파일만. `.gitignore`된 변경은 비범위 |
| 롤백 실수로 사용자 작업 유실 | 롤백 전 확인 다이얼로그 + (선택) 자동 stash 백업 |

## 영향(Consequences)

새로 필요한 코드/UI:
- `code/src/main/git/gitService.ts` (가칭) — git 명령 wrapper (`diff`, `status`, `checkout`, `stash` 등)
- `code/src/renderer/src/workspaces/CodeChangesView.tsx` — 중앙 "변경사항" 탭 (§4.7)
- `code/src/renderer/src/components/DiffEditor.tsx` — Monaco DiffEditor wrapper
- preload `window.api.git`에 `diffStatus()`, `diffFile()`, `checkout()` 등 추가
- 의존성: `monaco-editor` 또는 `@monaco-editor/react` 추가 (~10MB)
- 향후 `claude_code_changes` 테이블 (선택, v0.3) — Claude가 친 시점/파일 메타 기록

기획 문서에 미치는 영향:
- 00-프로젝트_개요.md: 한 줄 포지션 + 핵심 가치 + 주요 기능 + 비목표 갱신
- 01-요구사항.md FR-11 신설
- 03-UI_설계.md §3.2 탭 목록 + §4.7 신규
- 04-기능상세/코드_변경_뷰어.md 신규 (본 ADR의 구체 절차)
- 05-로드맵.md Phase 19/20 신설

## 폐기 조건

- Cursor/Claudia/Anthropic이 동등한 기능을 무료 제공하면 본 ADR 재검토
- 사용자가 "코드 편집까지 본 앱에서 하고 싶다"는 강한 요구가 다수 발생하면, "Monaco를 read-write로 확장 + 단일 파일 편집"으로 점진 확장 검토 (단, VSCode 풀 이식은 영구 비목표)
