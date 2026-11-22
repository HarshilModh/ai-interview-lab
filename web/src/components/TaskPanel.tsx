import { useState } from "react";
import type { Attempt } from "../api";
import { ChevronIcon } from "./Icons";
import { Rubric } from "./Rubric";

/** Minimal rendering for the task text: headings, bullets, paragraphs, `code` and **bold**. */
function inline(text: string, key: number) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <span key={key}>
      {parts.map((p, i) =>
        p.startsWith("`") ? <code key={i}>{p.slice(1, -1)}</code> : p.startsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : p,
      )}
    </span>
  );
}

function Markdown({ text }: { text: string }) {
  const blocks: JSX.Element[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) {
      blocks.push(<ul key={blocks.length}>{bullets.map((b, i) => <li key={i}>{inline(b, i)}</li>)}</ul>);
      bullets = [];
    }
  };
  for (const line of text.split("\n")) {
    if (line.startsWith("- ")) {
      bullets.push(line.slice(2));
      continue;
    }
    flush();
    if (line.startsWith("# ")) blocks.push(<h3 key={blocks.length}>{line.slice(2)}</h3>);
    else if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line, 0)}</p>);
  }
  flush();
  return <>{blocks}</>;
}

type View = "task" | "rubric";

export function TaskPanel({ attempt }: { attempt: Attempt }) {
  const [collapsed, setCollapsed] = useState(false);
  const [view, setView] = useState<View>("task");
  if (collapsed) {
    return (
      <aside className="task collapsed">
        <button className="small" onClick={() => setCollapsed(false)} aria-label="Show task">
          <ChevronIcon width={12} height={12} style={{ transform: "rotate(180deg)" }} /> Task
        </button>
      </aside>
    );
  }
  return (
    <aside className="task" aria-label="Task">
      <div className="panel-head task-head">
        <div className="task-switch" role="tablist" aria-label="Task panel">
          {(["task", "rubric"] as View[]).map((v) => (
            <button
              key={v}
              role="tab"
              id={`task-tab-${v}`}
              aria-selected={view === v}
              aria-controls={`task-view-${v}`}
              className={view === v ? "on" : ""}
              onClick={() => setView(v)}
            >
              {v === "task" ? "Task" : "Rubric"}
            </button>
          ))}
        </div>
        <button className="small" onClick={() => setCollapsed(true)} aria-label="Hide task">
          Hide <ChevronIcon width={12} height={12} />
        </button>
      </div>
      <div className="task-body" role="tabpanel" id={`task-view-${view}`} aria-labelledby={`task-tab-${view}`}>
        {view === "rubric" ? (
          <Rubric attempt={attempt} />
        ) : (
          <>
            <p className="time-limit">
              <span className="time-limit-num">{attempt.timeLimitMin} min</span>
              <span>
                Nominal time limit. There is no countdown; it places the time-management marks in your report.
              </span>
            </p>
            <Markdown text={attempt.task} />
            <h3>
              Tickets <span className="count">{attempt.tickets.length}</span>
            </h3>
            <ol className="tickets">
              {attempt.tickets.map((t) => (
                <li key={t.id}>
                  <span className="ticket-id">{t.id}</span>
                  <span>{t.text}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </aside>
  );
}
