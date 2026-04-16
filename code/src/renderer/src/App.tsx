import { useEffect, useState } from 'react';

export default function App(): JSX.Element {
  const [version, setVersion] = useState<string>('...');

  useEffect(() => {
    window.api
      ?.getVersion()
      .then(setVersion)
      .catch(() => setVersion('unknown'));
  }, []);

  return (
    <div className="app-bootstrap">
      <h1>claude-dev-studio</h1>
      <p>Phase 3 — 스캐폴딩 완료. 현재는 빈 창 확인용.</p>
      <p>
        앱 버전: <code>{version}</code>
      </p>
      <p className="hint">다음 Phase에서 3-컬럼 레이아웃으로 교체됩니다.</p>
    </div>
  );
}
