import { useRef, useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  ExternalLink,
  Monitor,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { useProjectStore, selectActiveProject } from '@renderer/stores/projectStore';
import { useUiStore } from '@renderer/stores/uiStore';

/**
 * 내장 웹뷰어 (03-UI_설계.md §4.3, FR-4)
 * Electron <webview> 태그를 사용하여 프로젝트 웹 URL을 렌더링.
 *
 * 디자인 폭(designWidth) 개념:
 * - webview 요소의 CSS width를 designWidth로 고정 → 페이지는 자신의 viewport를
 *   그 폭으로 인식 (모바일 미디어쿼리 트리거 가능).
 * - 렌더링 크기는 wrapper에 맞춰 CSS transform: scale()로 조절.
 *   • designWidth > wrapper: scale out (가로 스크롤 방지)
 *   • designWidth ≤ wrapper: scale 1 + 가운데 정렬 (양옆 여백은 흰 배경)
 */

interface ViewportPreset {
  label: string;
  width: number;
}

const PRESETS: ViewportPreset[] = [
  { label: '📱 360 (Mobile S)', width: 360 },
  { label: '📱 414 (Mobile L)', width: 414 },
  { label: '📲 768 (Tablet)', width: 768 },
  { label: '💻 1280 (Laptop)', width: 1280 },
  { label: '🖥 1920 (Desktop)', width: 1920 }
];

const DEFAULT_DESIGN_WIDTH = 1920;

export default function WebViewerView(): JSX.Element {
  const active = useProjectStore(selectActiveProject);
  const webviewRef = useRef<Electron.WebviewTag | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [url, setUrl] = useState(active?.defaultWebUrl || 'about:blank');
  const [inputUrl, setInputUrl] = useState(url);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [loading, setLoading] = useState(false);
  const [designWidth, setDesignWidth] = useState(DEFAULT_DESIGN_WIDTH);
  const [actualSize, setActualSize] = useState(false);
  const [wrapperSize, setWrapperSize] = useState({ w: 0, h: 0 });
  const activeTab = useUiStore((s) => s.activeTab);

  // 프로젝트 전환 시 또는 정보 탭에서 기본 웹 URL 수정 시 즉시 반영
  useEffect(() => {
    const defaultUrl = active?.defaultWebUrl || 'about:blank';
    setUrl(defaultUrl);
    setInputUrl(defaultUrl);
  }, [active?.id, active?.defaultWebUrl]);

  // Phase 23: Claude가 web.navigate 호출 시 URL 동기화
  useEffect(() => {
    window.api.ui.onWebNavigate((targetUrl) => {
      setUrl(targetUrl);
      setInputUrl(targetUrl);
    });
  }, []);

  // Phase 23: Claude가 web.set_viewport_width 호출 시 디자인 폭 변경
  useEffect(() => {
    window.api.ui.onWebViewportChanged((w) => {
      const clamped = Math.min(1920, Math.max(360, Math.round(w)));
      setDesignWidth(clamped);
    });
  }, []);

  // Phase 23: 현재 URL을 main에 통보 (Claude의 web.get_current_url + Playwright 동기화용)
  useEffect(() => {
    if (url && url !== 'about:blank') {
      void window.api.ui.notifyWebUrl(url);
    }
  }, [url]);

  // wrapper 크기 추적
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      if (!e) return;
      setWrapperSize({ w: e.contentRect.width, h: e.contentRect.height });
    });
    ro.observe(wrapper);
    return () => ro.disconnect();
  }, []);

  // web 탭이 활성화될 때 강제 재측정 (visibility:hidden 상태에서 ResizeObserver가
  // 0으로 굳은 경우 대비). 항상-mount 구조의 보조 안전장치.
  useEffect(() => {
    if (activeTab !== 'web') return;
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setWrapperSize((prev) =>
        Math.abs(prev.w - rect.width) < 1 && Math.abs(prev.h - rect.height) < 1
          ? prev
          : { w: rect.width, h: rect.height }
      );
    }
  }, [activeTab]);

  const attachWebviewEvents = useCallback((wv: Electron.WebviewTag) => {
    wv.addEventListener('did-start-loading', () => setLoading(true));
    wv.addEventListener('did-stop-loading', () => {
      setLoading(false);
      setCanGoBack(wv.canGoBack());
      setCanGoForward(wv.canGoForward());
      setInputUrl(wv.getURL());
    });
    wv.addEventListener('did-navigate', () => {
      const currentUrl = wv.getURL();
      setInputUrl(currentUrl);
      setCanGoBack(wv.canGoBack());
      setCanGoForward(wv.canGoForward());
      void window.api.ui.notifyWebUrl(currentUrl);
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
      window.open(currentUrl, '_blank');
    }
  };

  if (!active) {
    return <div className="panel-empty">프로젝트를 선택하세요.</div>;
  }

  // 렌더 계산
  // - Fit 모드(default): designWidth > wrapper면 transform-scale로 축소해 가로 스크롤 방지
  // - Actual(1:1) 모드: 항상 scale=1, designWidth > wrapper면 가로 스크롤 허용
  const fitScale =
    wrapperSize.w > 0 && designWidth > wrapperSize.w ? wrapperSize.w / designWidth : 1;
  const scale = actualSize ? 1 : fitScale;
  const needsHScroll = actualSize && designWidth > wrapperSize.w;
  const scalePercent = Math.round(scale * 100);

  const innerWidth = designWidth;
  const innerHeight = scale < 1 && wrapperSize.h > 0 ? wrapperSize.h / scale : wrapperSize.h;
  const leftOffset = needsHScroll
    ? 0
    : Math.max(0, (wrapperSize.w - designWidth) / 2);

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

        {/* 디자인 폭 선택 (모바일/태블릿/데스크톱 프리뷰) */}
        <div
          className="flex items-center gap-1 px-2 py-1 bg-app-bg-tertiary border border-white/5 rounded"
          title="페이지 viewport 폭 (360~1920) — 모바일 미디어쿼리 테스트용"
        >
          <Monitor size={12} className="text-app-text-muted" />
          <select
            value={PRESETS.some((p) => p.width === designWidth) ? designWidth : 'custom'}
            onChange={(e) => {
              const v = e.target.value;
              if (v !== 'custom') setDesignWidth(Number(v));
            }}
            className="bg-transparent text-xs text-app-text-primary focus:outline-none cursor-pointer"
          >
            {PRESETS.map((p) => (
              <option key={p.width} value={p.width} className="bg-app-bg-secondary">
                {p.label}
              </option>
            ))}
            {!PRESETS.some((p) => p.width === designWidth) && (
              <option value="custom" className="bg-app-bg-secondary">
                사용자 지정
              </option>
            )}
          </select>
          <input
            type="number"
            min={360}
            max={1920}
            step={10}
            value={designWidth}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (!Number.isFinite(n)) return;
              setDesignWidth(Math.min(1920, Math.max(360, Math.round(n))));
            }}
            className="w-14 bg-transparent text-xs font-mono text-app-text-primary focus:outline-none text-right"
            aria-label="디자인 폭 (px)"
          />
          <span className="text-[10px] text-app-text-muted">px</span>
          {scale < 1 && (
            <span
              className="text-[10px] font-mono text-app-warning border-l border-white/10 pl-1.5 ml-0.5"
              title={`${designWidth}px 페이지를 패널 폭에 맞춰 ${scalePercent}%로 축소 표시 중. "1:1" 버튼으로 실제 크기 보기.`}
            >
              {scalePercent}%
            </span>
          )}
        </div>

        {/* Fit ↔ 1:1 토글 */}
        <button
          type="button"
          onClick={() => setActualSize((v) => !v)}
          className={
            actualSize
              ? 'flex items-center gap-1 px-2 py-1 rounded border border-app-accent/40 bg-app-accent/15 text-app-accent text-[11px] font-medium'
              : 'flex items-center gap-1 px-2 py-1 rounded border border-white/5 bg-app-bg-tertiary text-app-text-muted hover:text-app-text-primary text-[11px] font-medium'
          }
          title={
            actualSize
              ? '실제 크기 모드 — 가로 스크롤 허용. 클릭하여 맞춤 모드로 전환.'
              : '맞춤 모드 — 패널 폭에 자동 축소. 클릭하여 실제 크기(1:1)로 전환.'
          }
        >
          {actualSize ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
          {actualSize ? '1:1' : 'Fit'}
        </button>

        <button
          type="button"
          onClick={openExternal}
          className="p-1.5 rounded hover:bg-white/5 transition-colors"
          aria-label="외부 브라우저로 열기"
        >
          <ExternalLink size={14} />
        </button>
      </div>

      {/* 웹뷰 영역 — designWidth 기반 렌더. 흰 배경은 webview에만 (wrapper 양옆은 디바이스 프레임) */}
      <div
        ref={wrapperRef}
        className={
          needsHScroll
            ? 'flex-1 relative overflow-x-auto overflow-y-hidden'
            : 'flex-1 relative overflow-hidden'
        }
      >
        {url !== 'about:blank' ? (
          // 1:1 + designWidth>wrapper일 때 wrapper의 가로 스크롤이 작동하려면 inner div가
          // 실제 designWidth만큼 폭을 점유해야 함.
          // ResizeObserver 측정 전에는 height='100%'로 fallback (빈 화면 방지)
          <div
            style={{
              width: needsHScroll ? `${designWidth}px` : '100%',
              height: '100%',
              position: 'relative'
            }}
          >
            <webview
              ref={webviewCallbackRef}
              src={url}
              style={{
                background: 'white',
                position: 'absolute',
                top: 0,
                left: `${leftOffset}px`,
                width: `${innerWidth}px`,
                height:
                  scale < 1 && wrapperSize.h > 0 ? `${innerHeight}px` : '100%',
                transform: scale < 1 ? `scale(${scale})` : 'none',
                transformOrigin: '0 0'
              }}
              // @ts-ignore - webview attribute
              allowpopups="true"
            />
          </div>
        ) : (
          <div className="flex items-center justify-center h-full panel-empty">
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
