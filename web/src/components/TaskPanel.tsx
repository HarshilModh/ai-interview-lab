import { useState, type ReactNode } from "react";
import type { Attempt } from "../api";
import { ChatIcon, ChevronIcon } from "./Icons";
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

type View = "task" | "rubric" | "assistant";

const LABEL: Record<View, string> = { task: "Task", rubric: "Rubric", assistant: "Assistant" };

/**
 * The side panel: the task, the rubric and (when it is on) the assistant's chat, as three tabs.
 * The chat stays mounted while another tab is shown or the panel is hidden, so a reply that is
 * streaming keeps going; its tab shows a dot meanwhile.
 */
export function TaskPanel({ attempt, assistant, assistantBusy = false }: { attempt: Attempt; assistant?: ReactNode; assistantBusy?: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const [view, setView] = useState<View>(assistant ? "assistant" : "task");
  const views: View[] = assistant ? ["task", "rubric", "assistant"] : ["task", "rubric"];
  const shown = !assistant && view === "assistant" ? "task" : view;
  return (
    <aside className={collapsed ? "task collapsed" : "task"} aria-label="Task">
      {collapsed ? (
        <button className="small" onClick={() => setCollapsed(false)} aria-label="Show task">
          <ChevronIcon width={12} height={12} style={{ transform: "rotate(180deg)" }} /> {LABEL[shown]}
          {assistantBusy && <span className="dot ok live-dot" aria-label="a reply is streaming" />}
        </button>
      ) : (
      <div className="panel-head task-head">
        <div className="task-switch" role="tablist" aria-label="Task panel">
          {views.map((v) => (
            <button
              key={v}
              role="tab"
              id={`task-tab-${v}`}
              aria-selected={shown === v}
              aria-controls={`task-view-${v}`}
              className={shown === v ? "on" : ""}
              onClick={() => setView(v)}
            >
              {v === "assistant" && <ChatIcon width={12} height={12} />}
              {LABEL[v]}
              {v === "assistant" && assistantBusy && shown !== "assistant" && <span className="dot ok live-dot" aria-label="a reply is streaming" />}
            </button>
          ))}
        </div>
        <button className="small" onClick={() => setCollapsed(true)} aria-label="Hide task">
          Hide <ChevronIcon width={12} height={12} />
        </button>
      </div>
      )}
      {!collapsed && shown !== "assistant" && (
      <div className="task-body" role="tabpanel" id={`task-view-${shown}`} aria-labelledby={`task-tab-${shown}`}>
        {shown === "rubric" ? (
          <Rubric attempt={attempt} />
        ) : (
          <>
            <p className="time-limit">
              {attempt.timeLimitMin === null ? (
                <>
                  <span className="time-limit-num">No limit</span>
                  <span>This round has no time limit, so time management is not scored.</span>
                </>
              ) : attempt.template !== null ? (
                <>
                  <span className="time-limit-num">{attempt.timeLimitMin} min</span>
                  <span>The countdown is in the top bar. At zero the attempt finishes by itself: unsaved changes are not kept.</span>
                </>
              ) : (
                <>
                  <span className="time-limit-num">{attempt.timeLimitMin} min</span>
                  <span>Nominal time limit. There is no countdown; it places the time-management marks in your report.</span>
                </>
              )}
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
      )}
      {assistant && (
        <div className="task-chat" role="tabpanel" id="task-view-assistant" aria-labelledby="task-tab-assistant" hidden={collapsed || shown !== "assistant"}>
          {assistant}
        </div>
      )}
    </aside>
  );
}
