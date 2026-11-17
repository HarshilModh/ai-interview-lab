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
 * read-only. One box per ticket whose bug is fixed; the files stay open to consult.
 */
export function ExplainStep({ attempt, busy, error, onSubmit, onSkip }: Props) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const tickets = attempt.tickets.filter((t) => attempt.fixedTickets?.includes(t.id));
  const pending = attempt.finalRunPending;
  const tooLong = tickets.some((t) => (answers[t.id] ?? "").length > EXPLANATION_LIMIT);

  return (
    <aside className="explain" aria-label="Explain your fixes">
      <div className="panel-head">
        <span>Explain your fixes</span>
      </div>
      <div className="explain-body">
        {pending ? (
          <p className="muted" role="status">
            Running the final tests…
          </p>
        ) : (
          <>
            <p className="explain-lede">
              Final score: <strong>{attempt.score ? `${attempt.score.passed} of ${attempt.score.total}` : "no scored run"}</strong>. In a sentence or
              two for each fix: what was wrong, and why is your change right? You can still open files to look, but not change them.
            </p>
            {tickets.map((t) => {
              const value = answers[t.id] ?? "";
              const left = EXPLANATION_LIMIT - value.length;
              return (
                <div key={t.id} className="explain-item">
                  <label htmlFor={`explain-${t.id}`}>
                    <span className="ticket-id">{t.id}</span>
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
