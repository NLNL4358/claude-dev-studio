# ADR-0008: GUI 상태 = uiStore + IPC로 외부 제어 가능하게

- **상태**: 수락됨
- **일자**: 2026-04-20
- **관련 섹션**: 04-기능상세/Claude_능동제어.md, 03-UI_설계.md
- **관련 ADR**: 0007 (자체 MCP 서버)

## 맥락

본 앱의 5개 탭(정보/DB뷰어/웹뷰어/MCP대시보드/변경사항)은 현재 `WorkspacePanel.tsx`의 `useState(active)`로 관리된다. 사용자가 탭을 클릭하는 것 외에는 전환 트리거가 없다.

ADR-0007에서 본 앱이 자체 MCP 서버를 제공하기로 결정했고, 그 서버의 `app.set_active_tab` 도구는 **외부에서 본 앱의 GUI 상태를 조작**해야 한다. 그러려면 GUI 상태가:

1. 컴포넌트 로컬이 아닌 **공유 store**에 있어야 (외부에서 접근 가능)
2. main 프로세스가 IPC로 **변경 트리거**할 수 있어야

## 고려한 대안

### A. Component prop drilling
- 장점: 변경 최소
- 단점: 외부에서 접근 어려움. 근본적으로 외부 제어 불가능

### B. React Context API
- 장점: React 표준
- 단점: 외부(main process) 접근 불가. ChatPanel에서 활성 탭 알기 어려움

### C. Zustand uiStore + IPC ← **선택**
- 장점:
  - 본 앱 이미 Zustand 사용 중 (projectStore, connectionStore, claudeStore)
  - main → IPC `ui:setActiveTab(key)` → renderer에서 store 업데이트 → React 자동 리렌더
  - renderer → IPC `ui:getState()` 로 양방향
  - MCP 서버가 main IPC 호출 → store 업데이트 → 사용자 화면 변경
- 단점: 약간의 코드 추가 (store + IPC + WorkspacePanel 수정)

### D. 새 라이브러리 (Redux 등)
- 장점: 더 강력
- 단점: 새 의존성 + 본 앱 패턴(Zustand)과 일관성 깨짐

## 결정

**C: Zustand uiStore + IPC**.

세부 결정:
1. **uiStore 정의** (`code/src/renderer/src/stores/uiStore.ts`):
   ```typescript
   interface UiState {
     activeTab: TabKey;
     selectedFile: string | null; // 변경사항 탭에서 선택된 파일
     selectedConnection: string | null; // DB 뷰어에서 선택된 연결
     setActiveTab: (key: TabKey) => void;
     setSelectedFile: (path: string | null) => void;
     setSelectedConnection: (alias: string | null) => void;
   }
   ```
2. **IPC 핸들러** (`code/src/main/ipc/uiHandlers.ts`):
   - `ui:setActiveTab(key)`: main → renderer로 이벤트 전송 (`ui:tab-changed`)
   - `ui:getState()`: 현재 상태 조회 (renderer가 보낸 last-known 사용)
3. **WorkspacePanel 수정**:
   - `useState(active)` → `useUiStore(s => s.activeTab)`
   - tab 클릭 시 `setActiveTab` 호출
   - main에서 `ui:tab-changed` 이벤트 수신 → store 업데이트
4. **MCP 서버의 set_active_tab 도구** → main IPC `ui:setActiveTab` 호출

## 흐름 예시

```
사용자: "DB 탭 열어줘"
  ↓
Claude CLI → MCP 서버 호출 → app.set_active_tab({ key: 'db' })
  ↓
MCP 서버 (UtilityProcess) → MessageChannelMain → main 프로세스
  ↓
main 프로세스: mainWindow.webContents.send('ui:tab-changed', 'db')
  ↓
renderer (preload listener) → useUiStore.setState({ activeTab: 'db' })
  ↓
WorkspacePanel 자동 리렌더 → DB 뷰어 표시 → 사용자 화면 변경
```

## 리스크 및 완화

| 리스크 | 완화 |
|-------|------|
| 사용자가 보던 탭이 갑자기 바뀜 (UX 혼란) | "Claude가 탭을 변경했습니다" 토스트 (선택) |
| store 동기화 race condition | main이 last-known 상태만 신뢰. renderer가 변경 시 main에 알림 |
| 탭 전환이 너무 자주 발생 | MCP 도구 응답 결과를 미리 보고 사용자가 탭 전환 옵션 거부 가능 (Phase 24+) |

## 영향(Consequences)

신규 코드:
- `code/src/renderer/src/stores/uiStore.ts`
- `code/src/main/ipc/uiHandlers.ts`
- `code/src/preload/index.ts`: `window.api.ui.*` 추가

수정 코드:
- `code/src/renderer/src/panels/WorkspacePanel.tsx`: useState → uiStore
- 다른 컴포넌트도 점진적으로 uiStore 사용 (선택된 파일, 연결 등)

기획 문서:
- 03-UI_설계.md §3.2 보강 (탭 전환 외부 트리거 가능)
- 04-기능상세/Claude_능동제어.md §3.1 (app.set_active_tab 도구)

## 폐기 조건

- React 외 다른 UI 프레임워크로 전환하면 재검토
- MCP가 GUI 직접 제어 표준을 정의하면 그쪽으로 전환
