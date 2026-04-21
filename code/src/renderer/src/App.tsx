import { useEffect, useState } from 'react';
import MainLayout from '@renderer/layouts/MainLayout';
import { useClaudeStore } from '@renderer/stores/claudeStore';
import SafetyConfirmModal, {
  type SafetyConfirmRequest
} from '@renderer/components/SafetyConfirmModal';

export default function App(): JSX.Element {
  const initClaude = useClaudeStore((s) => s.init);
  const [safetyQueue, setSafetyQueue] = useState<SafetyConfirmRequest[]>([]);

  useEffect(() => {
    void initClaude();
  }, [initClaude]);

  // 위험 쿼리 확인 요청 수신 — 큐에 쌓아 동시 다발에도 순차 처리
  useEffect(() => {
    window.api.safety.onConfirmRequired((payload) => {
      setSafetyQueue((prev) => [...prev, payload]);
    });
  }, []);

  const current = safetyQueue[0] ?? null;
  const handleResolve = (approved: boolean, typedDbName?: string): void => {
    if (!current) return;
    void window.api.safety.respondConfirm(current.requestId, approved, typedDbName);
    setSafetyQueue((prev) => prev.slice(1));
  };

  return (
    <>
      <MainLayout />
      {current && <SafetyConfirmModal request={current} onResolve={handleResolve} />}
    </>
  );
}
