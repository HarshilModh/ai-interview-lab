import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CloseIcon } from "./Icons";

/**
 * A TOUR: points at one part of the page after the other and says what it does.
 *
 * A part is found by its `data-tour` attribute. One that is not on the page has no step. The page
 * under the tour cannot be used until the tour is closed.
 */

export interface Step {
  /** The value of `data-tour` on the part it points at. */
  at: string;
  title: string;
  body: ReactNode;
}

export interface Box { left: number; top: number; width: number; height: number }
type Size = Pick<Box, "width" | "height">;

const GAP = 16;
const EDGE = 12;
const NARROW = 720;

/** Where the card goes: beside the part, else under or above it, else in the corner. On a small screen always at the bottom. */
export function placeCard(part: Box, card: Size, view: Size): { left: number; top: number } {
  const lowest = view.height - card.height - EDGE;
  const inside = (v: number, most: number) => Math.max(EDGE, Math.min(v, most));
  if (view.width < NARROW) return { left: EDGE, top: Math.max(EDGE, lowest) };
  const top = inside(part.top, lowest);
  const right = part.left + part.width + GAP;
  if (right + card.width + EDGE <= view.width) return { left: right, top };
  const left = part.left - GAP - card.width;
  if (left >= EDGE) return { left, top };
  const across = inside(part.left, view.width - card.width - EDGE);
  const under = part.top + part.height + GAP;
  if (under <= lowest) return { left: across, top: under };
  const above = part.top - GAP - card.height;
  if (above >= EDGE) return { left: across, top: above };
  return { left: view.width - card.width - EDGE, top: Math.max(EDGE, lowest) };
}

/** How far to scroll so that the part can be seen: to the middle, or to the top when the card covers the bottom or the part is high. */
export function scrollFor(part: Box, view: Size): number {
  const toTop = view.width < NARROW || part.height > view.height - 2 * GAP;
  return toTop ? part.top - GAP : part.top - (view.height - part.height) / 2;
}

const partOf = (step: Step) => document.querySelector<HTMLElement>(`[data-tour="${step.at}"]`);

export function Tour({ steps: all, onClose }: { steps: Step[]; onClose: () => void }) {
  // Looked up once: the page cannot be changed while the tour is open.
  const [steps] = useState(() => all.filter(partOf));
  const [n, setN] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const light = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const step = steps[n];
  const last = n === steps.length - 1;
  const go = (to: number) => setN(Math.max(0, Math.min(to, steps.length - 1)));

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const y = window.scrollY;
    dialog.current?.showModal();
    next.current?.focus();
    return () => {
      dialog.current?.close();
      window.scrollTo({ top: y, behavior: "instant" });
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    const part = step && partOf(step);
    if (!part) return;
    const view = () => ({ width: document.documentElement.clientWidth, height: window.innerHeight });
    window.scrollBy({ top: scrollFor(part.getBoundingClientRect(), view()), behavior: "instant" });
    const place = () => {
      if (!light.current || !card.current) return;
      const p = part.getBoundingClientRect();
      Object.assign(light.current.style, { left: `${p.left - 6}px`, top: `${p.top - 6}px`, width: `${p.width + 12}px`, height: `${p.height + 12}px` });
      const at = placeCard(p, { width: card.current.offsetWidth, height: card.current.offsetHeight }, view());
      Object.assign(card.current.style, { left: `${at.left}px`, top: `${at.top}px` });
    };
    place();
    // The dialog has no size before it is shown, which happens after the first run of this.
    const sized = new ResizeObserver(place);
    if (card.current) sized.observe(card.current);
    sized.observe(part); // a banner that appears meanwhile moves the parts under it
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      sized.disconnect();
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [step]);

  if (!step) return null;
  return (
    <dialog
      ref={dialog} className="tour" aria-labelledby="tour-h"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(n + 1);
        if (e.key === "ArrowLeft") go(n - 1);
      }}
    >
      <div ref={light} className="tour-light" aria-hidden="true" />
      <div ref={card} className="tour-card">
        <div className="tour-head">
          <span className="tour-count">{n + 1} of {steps.length}</span>
          <button type="button" className="tour-close" aria-label="Close the tour" onClick={onClose}><CloseIcon width={13} height={13} /></button>
        </div>
        <div aria-live="polite">
          <h2 id="tour-h">{step.title}</h2>
          {step.body}
        </div>
        <div className="tour-foot">
          {n > 0 && <button type="button" onClick={() => { go(n - 1); next.current?.focus(); }}>Back</button>}
          <button ref={next} type="button" className="primary" onClick={() => (last ? onClose() : go(n + 1))}>{last ? "Done" : "Next"}</button>
        </div>
      </div>
    </dialog>
  );
}
