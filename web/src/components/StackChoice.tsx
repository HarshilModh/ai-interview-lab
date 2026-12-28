import { useRef } from "react";
import { nextIndex, type Problem } from "./stacks";

/** Which tech stack to play a problem in. One radio group: Tab enters it, the arrow keys move and choose. */
export function StackChoice({ problem, chosen, onChoose }: { problem: Problem; chosen: string; onChoose: (stack: string) => void }) {
  const group = useRef<HTMLDivElement>(null);
  const names = problem.versions.map((v) => v.stackName ?? v.stack);
  return (
    <div
      ref={group}
      className="stack-choice"
      role="radiogroup"
      aria-label={`Tech stack for ${problem.title}`}
      onKeyDown={(e) => {
        const to = nextIndex(e.key, names.indexOf(chosen), names.length);
        if (to === null) return;
        e.preventDefault();
        onChoose(names[to]);
        group.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[to]?.focus();
      }}
    >
      {names.map((n) => (
        <button key={n} type="button" role="radio" aria-checked={n === chosen} tabIndex={n === chosen ? 0 : -1} onClick={() => onChoose(n)}>
          {n}
        </button>
      ))}
    </div>
  );
}
