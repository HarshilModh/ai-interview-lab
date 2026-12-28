import { useState } from "react";
import { EXPLANATION_LIMIT, type Attempt } from "../api";

interface Props {
  attempt: Attempt;
  busy: boolean;
  error: string | null;
  onSubmit: (answers: Record<string, string>) => void;
  onSkip: () => void;
}

/**
 * Shown while an attempt is finishing: the final run is done and the files are
 * read-only. One box per ticket whose bug is fixed or, in a staged round, per stage passed;
 * the files stay open to consult.
 */
export function ExplainStep({ attempt, busy, error, onSubmit, onSkip }: Props) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const staged = attempt.stages !== null;
  // Answers are sent under these ids: a ticket's own, or S1, S2 and so on for the stages.
  const items = attempt.stages
    ? attempt.stages.unlocked.filter((s) => s.passed).map((s) => ({ id: `S${s.number}`, mark: String(s.number), text: s.title }))
    : attempt.tickets.filter((t) => attempt.fixedTickets?.includes(t.id)).map((t) => ({ ...t, mark: t.id }));
  const heading = staged ? "Explain your stages" : "Explain your fixes";
  const pending = attempt.finalRunPending;
  const tooLong = items.some((t) => (answers[t.id] ?? "").length > EXPLANATION_LIMIT);

  return (
    <aside className="explain" aria-label={heading}>
      <div className="panel-head">
        <span>{heading}</span>
      </div>
      <div className="explain-body">
        {pending ? (
          <p className="muted" role="status">
            Running the final tests…
          </p>
        ) : (
          <>
            <p className="explain-lede">
              Final score: <strong>{attempt.score ? `${attempt.score.passed} of ${attempt.score.total}${staged ? " stages" : ""}` : "no scored run"}</strong>. In a sentence or
              two for each {staged ? "stage: how did you solve it, and why does that work?" : "fix: what was wrong, and why is your change right?"} You can still
              open files to look, but not change them.
            </p>
            {items.map((t) => {
              const value = answers[t.id] ?? "";
              const left = EXPLANATION_LIMIT - value.length;
              return (
                <div key={t.id} className="explain-item">
                  <label htmlFor={`explain-${t.id}`}>
                    <span className="ticket-id">
                      {staged && <span className="sr-only">Stage </span>}
                      {t.mark}
                    </span>{" "}
                    {t.text}
                  </label>
                  <textarea
                    id={`explain-${t.id}`}
                    rows={3}
                    value={value}
                    disabled={busy}
                    onChange={(e) => setAnswers((a) => ({ ...a, [t.id]: e.target.value }))}
                    aria-describedby={`explain-${t.id}-left`}
                  />
                  <span id={`explain-${t.id}-left`} className={`explain-left ${left < 0 ? "over" : ""}`}>
                    {left < 0 ? `${-left} over the limit` : `${left} characters left`}
                  </span>
                </div>
              );
            })}
            {error && (
              <div className="error-banner" role="alert">
                {error}
              </div>
            )}
            <div className="row explain-actions">
              <button onClick={onSkip} disabled={busy}>
                Skip
              </button>
              <button className="primary" onClick={() => onSubmit(answers)} disabled={busy || tooLong}>
                {busy ? "Saving…" : "Submit"}
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
