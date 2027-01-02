import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Attempt } from "../api";
import { ChatIcon, ChevronIcon } from "./Icons";
import { Rubric } from "./Rubric";
import { StageBrief } from "./StageBrief";
import { TaskText } from "./TaskText";

type View = "task" | "rubric" | "assistant";

const LABEL: Record<View, string> = { task: "Task", rubric: "Rubric", assistant: "Assistant" };

/**
 * The side panel: the task, the rubric and (when it is on) the assistant's chat, as three tabs.
 * The chat stays mounted while another tab is shown or the panel is hidden, so a reply that is
 * streaming keeps going; its tab shows a dot meanwhile.
 */
export function TaskPanel({ attempt, assistant, assistantBusy = false, showStage = 0 }: {
  attempt: Attempt;
  assistant?: ReactNode;
  assistantBusy?: boolean;
  /** Goes up by one each time the candidate asks to read the new stage. */
  showStage?: number;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [view, setView] = useState<View>(assistant ? "assistant" : "task");
  const views: View[] = assistant ? ["task", "rubric", "assistant"] : ["task", "rubric"];
  const shown = !assistant && view === "assistant" ? "task" : view;

  // "Read stage 2": open the task, then move the focus to its text once it is on screen.
  const stageRef = useRef<HTMLElement>(null);
  const stageShown = useRef(showStage);
  useEffect(() => {
    if (showStage === stageShown.current) return;
    setCollapsed(false);
    setView("task");
    if (!stageRef.current) return; // not on screen yet: this runs again after the change above
    stageShown.current = showStage;
    stageRef.current.focus();
  }, [showStage, shown, collapsed]);
  return (
    <aside className={collapsed ? "task collapsed" : "task"} aria-label="Task" data-tour="task">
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
            {attempt.stages && <StageBrief ref={stageRef} stages={attempt.stages} />}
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
            <TaskText text={attempt.task} />
            {!attempt.stages && (
              <>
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
