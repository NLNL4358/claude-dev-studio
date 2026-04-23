import { useEffect, useRef } from 'react';

/**
 * 모달이 열릴 때 첫 input에 자동 focus + Electron <webview>가 잡고 있는
 * keyboard focus를 강제로 빼앗아 옴.
 *
 * 배경: 사용자가 웹뷰어 탭에서 webview 안을 한 번이라도 클릭하면 OS-level
 * keyboard focus가 webview의 chromium 프로세스로 들어가고, 다른 탭의 input은
 * keystroke을 못 받음 (입력칸이 disabled처럼 보임). webview가 자체적으로 focus
 * 잃을 때까지 (보통 수십 초~분) 못 씀. 모달 열 때 명시적으로 webview blur +
 * input focus로 우회.
 *
 * 사용법:
 *   const inputRef = useFocusOnMount<HTMLInputElement>();
 *   <input ref={inputRef} ... />
 */
export function useFocusOnMount<T extends HTMLElement>(): React.RefObject<T> {
  const ref = useRef<T>(null);
  useEffect(() => {
    // 1. 현재 focus 가진 게 webview면 강제 blur
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === 'WEBVIEW' || active.tagName === 'IFRAME')) {
      active.blur();
    }
    // 2. 모든 webview에 대해 명시적 blur (혹시 hidden 상태로 남아있을 수도)
    document.querySelectorAll('webview').forEach((wv) => {
      try {
        (wv as unknown as { blur?: () => void }).blur?.();
      } catch {
        /* noop */
      }
    });
    // 3. 다음 tick에 input focus (모달 mount 직후 reflow 끝나고 안전하게)
    const t = setTimeout(() => {
      ref.current?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, []);
  return ref;
}
