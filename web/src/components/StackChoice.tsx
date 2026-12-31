import { useRef } from "react";
import { StackIcon } from "./Icons";
import { nextIndex } from "./stacks";

/** Which tech stack to play in, for every problem that has it. One radio group: Tab enters it, the arrow keys move and choose. */
export function StackChoice({ names, chosen, onChoose }: { names: string[]; chosen: string; onChoose: (stack: string) => void }) {
  const group = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={group}
      className="stack-choice"
      role="radiogroup"
      aria-label="Tech stack"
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
          <StackIcon name={n} />
          {n}
        </button>
      ))}
    </div>
  );
}
