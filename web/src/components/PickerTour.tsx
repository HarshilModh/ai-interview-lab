import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { TemplateInfo } from "../api";
import { ChatIcon, CloseIcon, EyeIcon, GaugeIcon } from "./Icons";

/**
 * THE TOUR OF THE CHALLENGE PAGE: points at one part of the page after the other and says what it does.
 *
 * A part is found by its `data-tour` attribute. One that is not on the page (there is only one tech
 * stack, for example) has no step. The page under the tour cannot be used until the tour is closed.
 */

/** What each shipped round is good for. A round without an entry shows its own summary. */
const GOOD_FOR: Record<string, string> = {
  "bugfix-open-assistant": "Ask as much as you like. It explains and gives hints, but you write every fix.",
  "bugfix-limited-assistant": "Little help: it sees only the file you have open, and its answers are limited.",
  "bugfix-untrusted-assistant": "It suggests changes, and some may be wrong. Practise checking them.",
  "staged-build": "Build a feature step by step instead of fixing bugs.",
  "free-practice": "No clock. You choose the assistant, or play without one.",
};

export interface Step {
  /** The value of `data-tour` on the part it points at. */
  at: string;
  title: string;
  body: ReactNode;
}

/** `counted`: whether this person's rounds are counted, as in hosted mode. */
export function tourSteps(templates: TemplateInfo[], counted: boolean): Step[] {
  return [
    {
      at: "challenge",
      title: "Challenge",
      body: (
        <>
          <p>The project you work in. Each one is small, but has several files and tests, like a real one.</p>
          <p>With <strong>bugs</strong>, you get bug reports and fix the code. They are drawn from a larger pool, so playing again usually gives you different ones. With <strong>stages</strong>, you build a feature.</p>
        </>
      ),
    },
    {
      at: "stack",
      title: "Tech stack",
      body: <p>The same problems, written with another framework. Choose the one you want to practise. A problem that doesn't have it is shown in its own.</p>,
    },
    {
      at: "round",
      title: "Round",
      body: (
        <>
          <p>The rules you play by: how much time you have, and what the AI assistant may do.</p>
          <dl>
            {templates.map((t) => (
              <div key={t.id}><dt>{t.name}</dt><dd>{GOOD_FOR[t.id] ?? t.summary}</dd></div>
            ))}
          </dl>
        </>
      ),
    },
    {
      at: "assistant",
      title: "AI assistant",
      body: (
        <>
          <p>A chat beside your code. It can't change files or run commands. It uses your own Gemini or Claude key.</p>
          <dl>
            <div><dt><EyeIcon width={12} height={12} /> What it can see</dt><dd>The full repository, or only the file you have open.</dd></div>
            <div><dt><GaugeIcon width={12} height={12} /> Model</dt><dd>Strong is more capable. Weak is quicker, and more often wrong.</dd></div>
            <div><dt><ChatIcon width={12} height={12} /> Messages</dt><dd>How many answers you can get in the round.</dd></div>
          </dl>
          <p>You choose these in Free practice. In the other rounds they are fixed.</p>
        </>
      ),
    },
    {
      at: "start",
      title: "Start",
      body: (
        <>
          <p>Opens the project and starts the clock, if the round has one. When you finish, a report shows how you worked.</p>
          {counted && <p>A round counts for today once it starts, even if you end it early.</p>}
          <p><strong>First time here?</strong> Choose Free practice. There is no clock, and you don't need an AI key.</p>
        </>
      ),
    },
  ];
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

export function PickerTour({ steps: all, onClose }: { steps: Step[]; onClose: () => void }) {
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
