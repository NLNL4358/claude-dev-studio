# ADR-0004: Claude Code 연동 방식 = CLI child_process spawn

- **상태**: 수락됨 (잠정 — Phase 9 분석 후 재검토)
- **일자**: 2026-04-16
- **관련 섹션**: 04-기능상세/Claude_채팅.md

## 맥락

앱 내부에서 Claude와 대화하려면 Claude와의 통신 채널이 필요하다.

## 고려한 대안

### A. Anthropic API 직접 호출
- 장점: 프로토콜 명확, 제어 쉬움
- 단점: 사용자가 API 키 별도 관리, **MCP 자동 로드 안 됨**, 본 앱의 핵심 기능(MCP 활용)이 무의미해짐

### B. Claude Code CLI를 내부에서 spawn
- 장점: Claude Code가 이미 MCP/`.mcp.json` 처리, 사용자의 기존 Claude Code 설정 그대로 활용, 세션/메모리/슬래시커맨드 기능 자동 확보
- 단점: CLI의 stdin/stdout 프로토콜이 공식 문서화되지 않을 수 있음, 파싱 안정성 위험

### C. Claude Agent SDK
- 장점: 프로그래매틱 제어
- 단점: MCP 통합 여부/수준을 추가 확인 필요, 본 앱 목적(MCP 활용)과 정합성 검증 필요

## 결정

**B: CLI child_process spawn** (잠정).

결정 근거:
1. **MCP 자동 활용**: 본 앱의 존재 이유가 MCP 자동화인데, Claude Code가 `.mcp.json`을 이미 읽어 MCP 도구를 자동 노출
2. **사용자 설정 재사용**: 이미 `~/.claude.json`, 메모리, 슬래시 커맨드 등 사용자 자산 활용 가능
3. **업데이트 자동 반영**: Claude Code가 업그레이드되면 앱도 자동으로 최신 능력 확보

## 리스크 및 완화

| 리스크 | 완화 |
|-------|------|
| CLI stdout 포맷 변경 | 파서를 얇게, 포맷별 어댑터 패턴 |
| 동시 세션 리소스 | 세션 수 제한 (기본 3) |
| CLI 미설치 | 시작 시 체크 + 설치 안내 |
| 세션 재개 한계 | 메시지 재주입으로 컨텍스트 복원 (폴백) |

## 구현 시 확인 항목 (Phase 9 착수 시)

- [ ] `claude --help` 로 CLI 옵션 확인
- [ ] 인터랙티브 모드에서 stdin/stdout 형식 관찰
- [ ] JSON/JSONL 스트리밍 옵션 존재 여부
- [ ] 세션 영속화 옵션 (`--resume`, `--session-id` 등)
- [ ] MCP 로드 로그 확인 (stderr?)

## 영향(Consequences)

- Claude Code CLI를 **사전 설치 조건**으로 공지 (사용자 가이드)
- 앱 시작 시 버전 체크 (`claude --version`) → 너무 오래된 버전이면 업데이트 안내

## 폐기 조건

- CLI 프로토콜 안정성이 치명적으로 떨어질 경우 Claude Agent SDK로 전환 연구
