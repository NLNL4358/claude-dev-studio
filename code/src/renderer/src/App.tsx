import { useEffect } from 'react';
import MainLayout from '@renderer/layouts/MainLayout';
import { useClaudeStore } from '@renderer/stores/claudeStore';

export default function App(): JSX.Element {
  const initClaude = useClaudeStore((s) => s.init);

  useEffect(() => {
    void initClaude();
  }, [initClaude]);

  return <MainLayout />;
}
