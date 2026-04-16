# ADR-0001: 데스크톱 쉘로 Electron 선택 (vs Tauri)

- **상태**: 수락됨
- **일자**: 2026-04-16
- **관련 섹션**: 02-기술_아키텍처.md §2

## 맥락

Windows 기반 데스크톱 GUI 도구를 만들어야 한다. 후보: Electron, Tauri, Qt, WinUI.
React를 활용하고 웹뷰 기능(내장 브라우저)을 활용해야 함.

## 고려한 대안

### Electron
- 장점: 성숙, 에코시스템 크고 Node.js 직접 사용, `<webview>`/`BrowserView` 내장, 생태계 내 플러그인 풍부
- 단점: 메모리·디스크 사용량 큼, 실행파일 크기

### Tauri
- 장점: 바이너리 작음, Rust 기반 안전, 보안 정책 명확
- 단점: 브라우저 엔진이 OS 제공 WebView2/WebKit → **일관성 약함**, Node.js 네이티브 모듈 직접 사용 불가, 내장 `<webview>` 성숙도 낮음

### Qt / WinUI
- 본 프로젝트는 React 활용이 핵심 → 제외

## 결정

**Electron**.

결정 근거:
1. Node.js 풀 사용 가능 → MCP 서버(npm) 관리 용이
2. `<webview>` 내장 뷰어가 핵심 기능 (FR-4)
3. 풍부한 레퍼런스 (VS Code, Discord 등)
4. 개발 속도 우선 (판매 고려했을 때 MVP 출시가 더 중요)

## 영향(Consequences)

- 앱 크기/메모리 사용 → 최소화 노력 필요 (의존성 트리 관리, Electron 자체는 150~200MB)
- 보안: `contextIsolation`/`nodeIntegration=false` 엄수, preload로 API 최소 노출
- 자동 업데이트: electron-updater (향후)

## 폐기 조건

- 앱 크기·메모리가 사용자 수용 한계를 넘어설 경우 Tauri로 재검토 (v2.0 이후)
