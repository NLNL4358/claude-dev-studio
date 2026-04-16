import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import ProjectListPanel from '@renderer/panels/ProjectListPanel';
import WorkspacePanel from '@renderer/panels/WorkspacePanel';
import ChatPanel from '@renderer/panels/ChatPanel';

/**
 * 3-컬럼 메인 레이아웃 (03-UI_설계.md §1)
 * - 왼쪽: 프로젝트 목록 (200px 기본)
 * - 중앙: 작업 영역 (가변)
 * - 오른쪽: Claude 채팅 (320px 기본)
 * 패널 간 경계를 드래그하여 리사이즈 가능.
 */
export default function MainLayout(): JSX.Element {
  return (
    <PanelGroup direction="horizontal" className="h-screen w-screen">
      {/* 왼쪽 패널 */}
      <Panel defaultSize={14} minSize={8} maxSize={30} className="min-w-[160px]">
        <ProjectListPanel />
      </Panel>

      <PanelResizeHandle className="w-[2px] bg-white/5" />

      {/* 중앙 패널 */}
      <Panel defaultSize={64} minSize={30}>
        <WorkspacePanel />
      </Panel>

      <PanelResizeHandle className="w-[2px] bg-white/5" />

      {/* 오른쪽 패널 */}
      <Panel defaultSize={22} minSize={16} maxSize={40} className="min-w-[240px]">
        <ChatPanel />
      </Panel>
    </PanelGroup>
  );
}
