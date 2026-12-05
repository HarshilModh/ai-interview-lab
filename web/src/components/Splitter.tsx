import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

/**
 * RESIZABLE PANELS.
 *
 * The IDE has four sizes the candidate can change by dragging the line between panels:
 *
 *   tree    the file tree's width            (the line to its right)
 *   bottom  the Tests/Terminal panel's height (the line above it)
 *   task    the Task/Explain column's width   (the line to its left)
 *   chat    the Assistant column's width      (the line to its left)
 *
 * How it fits together:
 *   - `useLayout()` keeps the four sizes (in pixels, or null for "the default") and saves
 *     them in this browser, so a reload keeps the candidate's layout.
 *   - `layoutStyle()` turns them into CSS variables (--w-tree, --h-bottom, --w-task,
 *     --w-chat) set on the work area. components.css reads them with the default as the
 *     fallback, so a size the candidate never touched still follows the narrow-window rules.
 *   - `<Splitter>` is the draggable line. It measures the panel next to it when a drag
 *     starts, so it does not need to know the default sizes.
 */

export type PanelKey = "tree" | "bottom" | "task" | "chat";
export type Layout = Record<PanelKey, number | null>;

const LAYOUT_KEY = "rehearse.layout";
const EMPTY: Layout = { tree: null, bottom: null, task: null, chat: null };

// The smallest and largest size for each panel, in pixels. The bottom panel's largest
// size also depends on the window (see `limitsFor`), so the editor never disappears.
const LIMITS: Record<PanelKey, { min: number; max: number }> = {
  tree: { min: 160, max: 480 },
  bottom: { min: 120, max: 900 },
  task: { min: 240, max: 640 },
  chat: { min: 280, max: 760 },
};

// The editor keeps at least this much height when the bottom panel grows.
const EDITOR_MIN_HEIGHT = 140;

function stored(): Layout {
  try {
    const raw = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return EMPTY;
    const out = { ...EMPTY };
    for (const k of Object.keys(EMPTY) as PanelKey[]) {
      const v = raw[k];
      if (typeof v === "number" && Number.isFinite(v)) out[k] = clamp(v, LIMITS[k].min, LIMITS[k].max);
    }
    return out;
  } catch {
    return EMPTY; // storage blocked or the value is broken: use the defaults
  }
}

const clamp = (v: number, min: number, max: number) => Math.round(Math.min(Math.max(v, min), max));

/** The four panel sizes, remembered on this browser. `set(key, null)` goes back to the default. */
export function useLayout(): { layout: Layout; set: (key: PanelKey, px: number | null) => void } {
  const [layout, setLayout] = useState<Layout>(stored);
  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // storage blocked: the layout still works, it just is not remembered
    }
  }, [layout]);
  const set = useCallback((key: PanelKey, px: number | null) => setLayout((l) => (l[key] === px ? l : { ...l, [key]: px })), []);
  return { layout, set };
}

/** The CSS variables for the work area. A size left at null is not set, so the CSS default applies. */
export function layoutStyle(layout: Layout): CSSProperties {
  const vars: Record<string, string> = {};
  if (layout.tree !== null) vars["--w-tree"] = `${layout.tree}px`;
  if (layout.bottom !== null) vars["--h-bottom"] = `${layout.bottom}px`;
  if (layout.task !== null) vars["--w-task"] = `${layout.task}px`;
  if (layout.chat !== null) vars["--w-chat"] = `${layout.chat}px`;
  return vars as CSSProperties;
}

interface Props {
  panel: PanelKey;
  /** What the line resizes, read out by screen readers ("Resize the file tree"). */
  label: string;
  /** Which neighbour is resized: the element just before the line, or just after it. */
  side: "before" | "after";
  /** "x" for a line between two columns, "y" for a line between two rows. */
  axis: "x" | "y";
  value: number | null;
  onChange: (px: number | null) => void;
}

/**
 * One draggable line between two panels. Drag it with the mouse, or focus it (Tab) and use
 * the arrow keys (Shift for bigger steps). Double-click or press Enter to go back to the
 * default size.
 */
export function Splitter({ panel, label, side, axis, value, onChange }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // The drag in progress: where the pointer started and how big the panel was then.
  const drag = useRef<{ start: number; size: number; max: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  // The panel this line resizes: its neighbour in the DOM.
  const target = () => (side === "before" ? ref.current?.previousElementSibling : ref.current?.nextElementSibling) as HTMLElement | null;
  const measure = () => {
    const r = target()?.getBoundingClientRect();
    return r ? (axis === "x" ? r.width : r.height) : 0;
  };
  // The bottom panel may grow only while the editor above it keeps its minimum height.
  const maxFor = () => {
    const { max } = LIMITS[panel];
    if (panel !== "bottom") return max;
    const parent = ref.current?.parentElement?.getBoundingClientRect().height ?? max;
    return Math.max(LIMITS.bottom.min, Math.min(max, parent - EDITOR_MIN_HEIGHT));
  };
  // Moving right/down grows a panel that sits before the line and shrinks one after it.
  const sign = side === "before" ? 1 : -1;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    ref.current?.setPointerCapture(e.pointerId); // keep the moves even over the editor or terminal
    drag.current = { start: axis === "x" ? e.clientX : e.clientY, size: measure(), max: maxFor() };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const pos = axis === "x" ? e.clientX : e.clientY;
    onChange(clamp(d.size + sign * (pos - d.start), LIMITS[panel].min, d.max));
  };
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (ref.current?.hasPointerCapture(e.pointerId)) ref.current.releasePointerCapture(e.pointerId);
  };

  // Keyboard: the arrows along the axis move the line by 16px (64px with Shift).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const back = axis === "x" ? "ArrowLeft" : "ArrowUp";
    const forward = axis === "x" ? "ArrowRight" : "ArrowDown";
    if (e.key === "Enter") {
      e.preventDefault();
      onChange(null);
      return;
    }
    if (e.key !== back && e.key !== forward) return;
    e.preventDefault();
    const step = (e.shiftKey ? 64 : 16) * (e.key === forward ? 1 : -1) * sign;
    onChange(clamp(measure() + step, LIMITS[panel].min, maxFor()));
  };

  // While dragging, the whole page shows the resize cursor (the pointer can leave the line).
  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add(axis === "x" ? "resizing-x" : "resizing-y");
    return () => document.body.classList.remove("resizing-x", "resizing-y");
  }, [dragging, axis]);

  return (
    <div
      ref={ref}
      className={`splitter splitter-${axis}${dragging ? " dragging" : ""}`}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuemin={LIMITS[panel].min}
      aria-valuemax={LIMITS[panel].max}
      aria-valuenow={value ?? undefined}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => onChange(null)}
      onKeyDown={onKeyDown}
    />
  );
}
