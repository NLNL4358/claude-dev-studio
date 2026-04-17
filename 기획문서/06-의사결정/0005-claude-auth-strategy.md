# ADR-0005: Claude 인증 전략 = 구독 OAuth(주) + API 키(보조), 둘 다 CLI에 위임

- **상태**: 수락됨
- **일자**: 2026-04-17
- **관련 섹션**: 04-기능상세/Claude_연결.md, 03-UI_설계.md (전역 설정 → Claude 탭, 온보딩 화면)
- **관련 ADR**: 0004 (CLI 통합)

## 맥락

ADR-0004에서 Claude Code CLI 위임 방식을 채택했지만, **사용자가 어떻게 인증하는가** 는 다루지 않았다. 사용자는 다양한 Claude 사용권을 보유한다:

- Pro / Team **구독자** : `claude login`(브라우저 OAuth)이 자연스러움
- API **크레딧** 사용자 : `ANTHROPIC_API_KEY` 환경변수가 자연스러움
- 회사·개인 다중 인증 보유 : 둘 다 가능해야

본 ADR은 본 앱이 **두 인증 방식을 어떻게 지원·관리·제시**하는지 결정한다.

## 고려한 대안

### A. OAuth 자체 구현
- 장점: 앱 안에서 완결된 UX
- 단점: Anthropic OAuth 클라이언트 등록·시크릿 관리·토큰 갱신·refresh 로직 부담 / 보안 취약점 가능성 / Claude Code CLI가 이미 처리하는 일을 중복 구현

### B. API 키만 지원
- 장점: 단순. 환경변수 주입만
- 단점: **Pro/Team 구독자에게 매우 불편** (이들은 보통 API 키가 없거나 별도 발급 필요)

### C. "인증은 사용자가 알아서, 앱은 무관여"
- 장점: 코드 0줄
- 단점: 첫 사용자가 채팅을 보내야 인증 실패를 알게 됨 — UX 처참

### D. 구독 OAuth(주) + API 키(보조), 둘 다 CLI에 위임 ← **선택**
- 장점: 사용자가 보유한 인증 자산 그대로 활용 / OAuth 토큰 관리는 CLI에 위임(보안·유지보수 위임) / API 키 fallback으로 OAuth 미지원 환경 커버
- 단점: 인증 상태 감지 로직이 두 경로를 모두 다뤄야 함 (단순 환경변수 주입보다 약간 복잡)

## 결정

**D**: 구독 OAuth를 주로 하되, 사용자가 원하면 API 키를 등록·사용할 수 있게 한다. 인증 자체(OAuth 토큰 교환·갱신, API 호출)는 모두 Claude Code CLI에 위임한다.

본 앱이 책임지는 것:
1. Claude Code CLI 설치 여부 자동 검증
2. 인증 상태 자동 감지 (`claude --version` + `claude /status` 또는 ping 호출)
3. 사용자가 "구독 로그인" 선택 시 → 터미널에서 `claude login` 실행 안내 (또는 CLI 호출 후 브라우저로 위임)
4. 사용자가 "API 키" 선택 시 → 입력란 제공, **keytar 안전 저장**, spawn 시점에 `ANTHROPIC_API_KEY` 환경변수로 주입
5. 인증 실패 시 명확한 안내 + 자동 복구 시도 1회

본 앱이 책임지지 않는 것:
- OAuth 토큰 자체의 저장/갱신/만료 처리 (CLI 내부 사항)
- API 키 발급/취소 (사용자가 Anthropic Console에서 직접)

## 리스크 및 완화

| 리스크 | 완화 |
|-------|------|
| `claude /status` 같은 인증 조회 명령이 CLI에 없을 수 있음 | ping 형태의 짧은 비인터랙티브 호출(`claude -p "ping"`)로 fallback |
| API 키가 keytar 미지원 환경 | keytar는 Electron 표준이라 Windows/macOS/Linux 주요 환경 지원 OK. 실패 시 명시적 에러 안내 |
| 자동 설치 후에도 인증 안 됨 | 설치 직후 자동 재검증 + 결과에 따라 다음 단계 안내 |
| API 키 평문 노출 | 로그/IPC/UI 모두 `sk-ant-...****` 마스킹 |

## 영향(Consequences)

새로 필요한 코드/UI:
- `code/src/main/claude/auth.ts` (가칭) — 상태 감지·검증 함수
- `code/src/main/installer/claudeInstaller.ts` (가칭) — npm 자동 설치 wrapper
- `code/src/renderer/src/workspaces/OnboardingView.tsx` — 첫 진입 사용자 안내
- 전역 설정 모달/뷰의 "Claude" 탭 — CLI 경로/인증 모드/API 키 입력
- McpDashboardView — "Claude Code CLI" 진단 카드
- preload `window.api.claude` 에 `getStatus()`, `install()`, `setApiKey()`, `clearApiKey()` 추가
- keytar 키 추가: 서비스 `claude-dev-studio`, 계정 `anthropic-api-key`

기획 문서에 미치는 영향:
- 01-요구사항.md FR-9.x 신설
- 03-UI_설계.md 온보딩/설정 탭/대시보드 카드 추가
- 04-기능상세/Claude_연결.md 신규 (본 ADR의 구체 절차)
- 05-로드맵.md Phase 16~17 신설

## 폐기 조건

- Anthropic이 OAuth/API 키 외 새로운 표준 인증 방식을 도입하면 본 ADR 보강
- Claude Code CLI가 인증 자체를 노출하지 않게 되거나(예: 항상 OAuth만), API 키 주입을 거부하면 → 인증 모드 단일화 ADR로 대체
