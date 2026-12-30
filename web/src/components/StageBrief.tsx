import { forwardRef } from "react";
import type { Attempt, UnlockedStage } from "../api";
import { ChevronIcon, LockIcon } from "./Icons";
import { TaskText } from "./TaskText";

/** A stage's text without its first line, which says the stage's number and title again. */
const body = (task: string) => task.replace(/^# .*\n+/, "");

function State({ stage, current }: { stage: UnlockedStage; current: boolean }) {
  if (stage.passed) return <span className="badge ok">Passed</span>;
  // The current stage has not been passed yet; an earlier one was, so a later run broke it.
  return current ? <span className="badge">Current</span> : <span className="badge bad">Failing</span>;
}

/**
 * The task of a staged round: the current stage's text, then every stage in order. Earlier
 * stages open to be read again; a locked one shows its number only. `ref` is the current
 * stage's text, so it can be focused when a stage unlocks.
 */
export const StageBrief = forwardRef<HTMLElement, { stages: NonNullable<Attempt["stages"]> }>(function StageBrief({ stages }, ref) {
  const { total, unlocked } = stages;
  const current = unlocked[unlocked.length - 1];
  const passed = unlocked.filter((s) => s.passed).length;
  const locked = total - unlocked.length;
  return (
    <>
      <section ref={ref} className="stage-now" tabIndex={-1} aria-label={`Stage ${current.number} of ${total}`}>
        <TaskText text={current.task} />
      </section>
      <h3>
        Stages{" "}
        <span className="count" aria-label={`${passed} of ${total} passed`}>
          {passed} / {total}
        </span>
      </h3>
      <ol className="stages" aria-label="Stages">
        {unlocked.map((s) =>
          s === current ? (
            <li key={s.number} aria-current="step">
              <div className="stage-row">
                <span className="stage-num">{s.number}</span>
                <span className="stage-title">{s.title}</span>
                <State stage={s} current />
              </div>
            </li>
          ) : (
            <li key={s.number}>
              <details>
                <summary className="stage-row">
                  <span className="stage-num">{s.number}</span>
                  <span className="stage-title">
                    {s.title} <ChevronIcon width={11} height={11} className="stage-caret" />
                  </span>
                  <State stage={s} current={false} />
                </summary>
                <div className="stage-text">
                  <TaskText text={body(s.task)} />
                </div>
              </details>
            </li>
          ),
        )}
        {Array.from({ length: locked }, (_, i) => (
          <li key={unlocked.length + i + 1} className="stage-row locked">
            <span className="stage-num">{unlocked.length + i + 1}</span>
            <span className="stage-title">Locked</span>
            <LockIcon width={13} height={13} />
          </li>
        ))}
      </ol>
      <p className="stage-hint">
        {passed === total
          ? `All ${total} stages pass. Finish when you are ready for your report.`
          : locked === 0
            ? "This is the last stage."
            : "The next stage unlocks when a test run passes every stage so far."}
      </p>
    </>
  );
});
