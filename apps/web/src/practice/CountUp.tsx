import { useEffect, useRef, useState } from "react";

const DURATION_MS = 2000;

/** The old site's count-up easing (countup.js easeOutExpo): fast, then settling. */
const easeOutExpo = (t: number) => ((1 - Math.pow(2, -10 * t)) * 1024) / 1023;

/**
 * A number that counts from its previous value to `value`, like the old
 * site's score table, with thousands separators. It starts from 0 when first shown.
 */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  const current = useRef(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = value;
      setShown(value);
      return;
    }
    from.current = current.current;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min((now - start) / DURATION_MS, 1);
      const v = t >= 1 ? value : Math.round(from.current + (value - from.current) * easeOutExpo(t));
      current.current = v;
      setShown(v);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <>{shown.toLocaleString("en-US")}</>;
}
