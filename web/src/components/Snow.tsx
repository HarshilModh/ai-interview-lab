import { useCallback, useEffect, useRef, useState } from "react";
import { colors, type ThemeName } from "../theme/tokens";
import { SnowflakeIcon } from "./Icons";
import { makeFlakes, moveFlake, rememberSnow, storedSnow, type Flake } from "./snowModel";

/** Whether it snows, remembered on this browser when storage allows. */
export function useSnow(): { on: boolean; toggle: () => void } {
  const [on, setOn] = useState(storedSnow);
  const toggle = useCallback(() => {
    setOn(!on);
    rememberSnow(!on);
  }, [on]);
  return { on, toggle };
}

export function SnowToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="icon-button snow-toggle"
      aria-pressed={on}
      aria-label="Snow"
      title={on ? "Turn snow off" : "Turn snow on"}
      onClick={onToggle}
    >
      <SnowflakeIcon />
    </button>
  );
}

/** White does not show on the light theme, so flakes are blue-grey there. */
const FLAKE_COLOR: Record<ThemeName, string> = { dark: colors.dark.ink, light: colors.light["control-border"] };

/** Snow over the whole window while working in a round. It never takes clicks, and stays still for people who ask for reduced motion. */
export function Snow({ theme }: { theme: ThemeName }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let flakes: Flake[] = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const tick = (now: number) => {
      // A tab that was in the background goes on where it stopped instead of jumping.
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      for (const f of flakes) moveFlake(f, dt, width, height);
      draw();
      frame = requestAnimationFrame(tick);
    };

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = () => {
      cancelAnimationFrame(frame);
      if (reduced.matches) return draw();
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const resize = () => {
      const size = canvas.getBoundingClientRect();
      const before = { width, height };
      width = size.width;
      height = size.height;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      // Resizing a canvas resets its drawing state.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = FLAKE_COLOR[theme];
      const next = makeFlakes(width, height);
      // Keep the flakes that are there, moved in proportion, so resizing the window does not reshuffle them.
      flakes = next.map((f, i) => {
        const old = flakes[i];
        return old ? { ...old, x: (old.x / before.width) * width, y: (old.y / before.height) * height } : f;
      });
      draw();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    start();
    reduced.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener("change", start);
    };
  }, [theme]);

  return <canvas ref={ref} className="snow" aria-hidden="true" />;
}
