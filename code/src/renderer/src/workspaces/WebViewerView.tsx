import { useRef, useState, useEffect, useCallback } from 'react';
import { ArrowLeft, ArrowRight, RotateCw, ExternalLink } from 'lucide-react';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';

/**
 * 내장 웹뷰어 (03-UI_설계.md §4.3, FR-4)
 * Electron <webview> 태그를 사용하여 프로젝트 웹 URL을 렌더링.
 */
export default function WebViewerView(): JSX.Element {
  const active = useProjectStore(selectActiveProject);
  const webviewRef = useRef<Electron.WebviewTag | null>(null);
  const [url, setUrl] = useState(active?.defaultWebUrl || 'about:blank');
  const [inputUrl, setInputUrl] = useState(url);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [loading, setLoading] = useState(false);

  // 프로젝트 전환 시 기본 URL로 이동
  useEffect(() => {
    const defaultUrl = active?.defaultWebUrl || 'about:blank';
    setUrl(defaultUrl);
    setInputUrl(defaultUrl);
  }, [active?.id]);

  const attachWebviewEvents = useCallback((wv: Electron.WebviewTag) => {
    wv.addEventListener('did-start-loading', () => setLoading(true));
    wv.addEventListener('did-stop-loading', () => {
      setLoading(false);
      setCanGoBack(wv.canGoBack());
      setCanGoForward(wv.canGoForward());
      setInputUrl(wv.getURL());
    });
    wv.addEventListener('did-navigate', () => {
      setInputUrl(wv.getURL());
      setCanGoBack(wv.canGoBack());
      setCanGoForward(wv.canGoForward());
    });
    wv.addEventListener('did-fail-load', (_e) => {
      setLoading(false);
    });
  }, []);

  const webviewCallbackRef = useCallback(
    (node: Electron.WebviewTag | null) => {
      if (node && node !== webviewRef.current) {
        webviewRef.current = node;
        attachWebviewEvents(node);
      }
    },
    [attachWebviewEvents]
  );

  const navigate = (targetUrl: string): void => {
    let normalized = targetUrl.trim();
    if (normalized && !normalized.startsWith('http') && !normalized.startsWith('about:')) {
      normalized = 'http://' + normalized;
    }
    setUrl(normalized);
    setInputUrl(normalized);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      navigate(inputUrl);
    }
  };

  const goBack = (): void => webviewRef.current?.goBack();
  const goForward = (): void => webviewRef.current?.goForward();
  const reload = (): void => webviewRef.current?.reload();
  const openExternal = (): void => {
    const currentUrl = webviewRef.current?.getURL() ?? url;
    if (currentUrl && currentUrl !== 'about:blank') {
      // electron-toolkit ElectronAPI에는 shell이 없으므로 IPC로 대체
      window.open(currentUrl, '_blank');
    }
  };

  if (!active) {
    return (
      <div className="text-app-text-muted text-sm">
        프로젝트를 선택하세요.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full -m-6">
      {/* 네비게이션 바 */}
      <div className="flex items-center gap-1 px-3 py-2 bg-app-bg-secondary border-b border-white/5">
        <button
          type="button"
          onClick={goBack}
          disabled={!canGoBack}
          className="p-1.5 rounded hover:bg-white/5 disabled:opacity-30 transition-colors"
          aria-label="뒤로"
        >
          <ArrowLeft size={14} />
        </button>
        <button
          type="button"
          onClick={goForward}
          disabled={!canGoForward}
          className="p-1.5 rounded hover:bg-white/5 disabled:opacity-30 transition-colors"
          aria-label="앞으로"
        >
          <ArrowRight size={14} />
        </button>
        <button
          type="button"
          onClick={reload}
          className="p-1.5 rounded hover:bg-white/5 transition-colors"
          aria-label="새로고침"
        >
          <RotateCw size={14} className={loading ? 'animate-spin' : ''} />
        </button>

        <input
          type="text"
          value={inputUrl}
          onChange={(e) => setInputUrl(e.target.value)}
          onKeyDown={handleKeyDown}
          className="flex-1 mx-2 bg-app-bg-tertiary border border-white/5 rounded px-3 py-1.5 text-sm font-mono focus:outline-none focus:border-app-accent/50"
          placeholder="https://localhost:3000"
        />

        <button
          type="button"
          onClick={openExternal}
          className="p-1.5 rounded hover:bg-white/5 transition-colors"
          aria-label="외부 브라우저로 열기"
        >
          <ExternalLink size={14} />
        </button>
      </div>

      {/* 웹뷰 영역 */}
      <div className="flex-1 relative">
        {url !== 'about:blank' ? (
          <webview
            ref={webviewCallbackRef}
            src={url}
            className="absolute inset-0 w-full h-full"
            // @ts-ignore - webview attribute
            allowpopups="true"
          />
        ) : (
          <div className="flex items-center justify-center h-full text-app-text-muted text-sm">
            <div className="text-center space-y-2">
              <p>기본 웹 URL이 설정되지 않았습니다.</p>
              <p className="text-xs">
                "정보" 탭에서 기본 웹 URL을 설정하거나,
                <br />
                위 주소창에 URL을 직접 입력하세요.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
