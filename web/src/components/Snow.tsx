import { useCallback, useEffect, useRef, useState } from "react";
import { colors, type ThemeName } from "../theme/tokens";
import { SnowflakeIcon } from "./Icons";
import { makeFlakes, moveFlake, rememberNote, rememberSnow, snowNow, type Flake } from "./snowModel";

/** Whether it snows, remembered on this browser when storage allows. */
export function useSnow() {
  const [{ on, note }, set] = useState(snowNow);
  const toggle = useCallback(() => {
    set({ on: !on, note: false });
    rememberSnow(!on);
  }, [on]);
  const noteDone = useCallback(() => {
    set((s) => ({ ...s, note: false }));
    rememberNote();
  }, []);
  return { on, note, toggle, noteDone };
}

export type SnowSwitch = ReturnType<typeof useSnow>;

/** As long as the animation of .snow-note, which fades it in and out. */
const NOTE_MS = 12_000;

/** Says once, for a moment, where snow that nobody asked for is turned off. */
function SnowNote({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, NOTE_MS);
    return () => clearTimeout(t);
  }, [onDone]);
  return <span className="snow-note" role="note">Turn the snow off here</span>;
}

export function SnowToggle({ snow: { on, note, toggle, noteDone } }: { snow: SnowSwitch }) {
  return (
    <span className="snow-spot">
      {note && <SnowNote onDone={noteDone} />}
      <button
        type="button"
        className="icon-button snow-toggle"
        aria-pressed={on}
        aria-label="Snow"
        title={on ? "Turn snow off" : "Turn snow on"}
        onClick={toggle}
      >
        <SnowflakeIcon />
      </button>
    </span>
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
