import { useState } from 'react';
import { Send, Bot, User } from 'lucide-react';
import { cn } from '@renderer/lib/utils';

/**
 * 오른쪽 Claude 채팅 패널 (03-UI_설계.md §5)
 * Phase 4는 정적 목업. Phase 9에서 Claude Code CLI 연동으로 교체.
 */

interface MockMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

const mockMessages: MockMessage[] = [
  {
    id: '1',
    role: 'user',
    content: '이 패널은 Phase 9에서 실제 Claude Code CLI와 연동됩니다.'
  },
  {
    id: '2',
    role: 'assistant',
    content:
      '현재는 정적 목업입니다. 3-컬럼 레이아웃과 리사이즈 동작을 확인하기 위한 플레이스홀더예요.'
  }
];

export default function ChatPanel(): JSX.Element {
  const [input, setInput] = useState('');

  return (
    <aside className="flex h-full flex-col bg-app-bg-secondary border-l border-white/5">
      {/* 상단: 세션 선택 (목업) */}
      <div className="p-3 border-b border-white/5 flex items-center justify-between">
        <span className="text-xs font-semibold text-app-text-muted uppercase tracking-wider">
          Claude Code
        </span>
        <select
          className="text-xs bg-app-bg-tertiary text-app-text-primary rounded px-2 py-1 border border-white/5"
          defaultValue="default"
        >
          <option value="default">기본 세션</option>
        </select>
      </div>

      {/* 메시지 목록 */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {mockMessages.map((msg) => (
          <MessageBubble key={msg.id} role={msg.role} content={msg.content} />
        ))}
      </div>

      {/* 입력 영역 */}
      <div className="border-t border-white/5 p-3">
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="명령 입력... (Phase 9에서 활성화)"
            rows={3}
            disabled
            className="flex-1 bg-app-bg-tertiary text-sm rounded-md p-2 text-app-text-primary placeholder:text-app-text-muted resize-none border border-white/5 focus:outline-none focus:border-app-accent/50 disabled:opacity-60"
          />
          <button
            type="button"
            disabled
            className="p-2 bg-app-accent text-white rounded-md hover:bg-app-accent/90 disabled:opacity-60 transition-colors"
            aria-label="전송"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
}

function MessageBubble({ role, content }: { role: 'user' | 'assistant'; content: string }): JSX.Element {
  const isUser = role === 'user';
  return (
    <div className={cn('flex gap-2', isUser ? 'flex-row-reverse' : 'flex-row')}>
      <div
        className={cn(
          'flex-shrink-0 h-6 w-6 rounded-full flex items-center justify-center text-[11px]',
          isUser ? 'bg-app-accent/20 text-app-accent' : 'bg-white/5 text-app-text-primary'
        )}
      >
        {isUser ? <User size={12} /> : <Bot size={12} />}
      </div>
      <div
        className={cn(
          'flex-1 rounded-lg p-2.5 text-sm',
          isUser
            ? 'bg-app-accent/10 text-app-text-primary'
            : 'bg-app-bg-tertiary text-app-text-primary'
        )}
      >
        {content}
      </div>
    </div>
  );
}
