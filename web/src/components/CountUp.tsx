import { useEffect, useState } from "react";

/** Counts from 0 to `to` once, then stays. With reduced motion it shows the value at once. */
export function CountUp({ to, ms = 700, delay = 250 }: { to: number; ms?: number; delay?: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (to === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setV(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / ms));
      setV(Math.round(to * (1 - Math.pow(1 - p, 4)))); // exponential ease-out
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms, delay]);
  return <>{v}</>;
}
