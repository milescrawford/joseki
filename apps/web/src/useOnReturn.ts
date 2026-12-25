import { useEffect, useRef } from "react";

const MIN_GAP_MS = 5_000;

/**
 * Run `f` when the person comes back to this page: the tab or app is shown again, the window gets
 * focus, or the page is restored from the back/forward cache. At most once every few seconds, since
 * these events often come together. Used to pick up what was saved on another device meanwhile.
 */
export function useOnReturn(f: () => void) {
  const latest = useRef(f);
  latest.current = f;
  useEffect(() => {
    let last = 0;
    const run = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      latest.current();
    };
    document.addEventListener("visibilitychange", run);
    window.addEventListener("focus", run);
    window.addEventListener("pageshow", run);
    return () => {
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("focus", run);
      window.removeEventListener("pageshow", run);
    };
  }, []);
}
