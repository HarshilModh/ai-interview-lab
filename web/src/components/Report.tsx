import type { Report as ReportData, ReportArea } from "../api";
import { CountUp } from "./CountUp";
import { CheckIcon, HelpIcon, MinusIcon } from "./Icons";

interface Props {
  report: ReportData;
  onFiles: () => void;
  onBack: () => void;
}

const BAND_TEXT: Record<ReportData["band"], string> = {
  "on track": "On track",
  borderline: "Borderline",
  "needs work": "Needs work",
};

function Pips({ score }: { score: number }) {
  return (
    <span className="pips" aria-hidden="true">
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={i <= score ? "on" : ""} style={{ "--p": i } as React.CSSProperties} />
      ))}
    </span>
  );
}

function AreaRow({ area, index }: { area: ReportArea; index: number }) {
  return (
    <tr className={area.score === null ? "not-scored" : ""} style={{ "--i": index } as React.CSSProperties}>
      <th scope="row">{area.label}</th>
      <td className="area-score">
        {area.score === null ? (
          <span className="muted">Not scored</span>
        ) : (
          <>
            <Pips score={area.score} />
            <strong aria-label={`${area.score} out of 4`}>{area.score} / 4</strong>
          </>
        )}
      </td>
      <td>
        {area.score === null ? (
          <span className="muted">{area.reason}</span>
        ) : (
          <>
            <div className="area-rule">{area.rule}</div>
            <div className="area-evidence">{area.evidence}</div>
          </>
        )}
      </td>
    </tr>
  );
}

/** The report of an ended attempt: score, band, areas with their rule and evidence, tickets and suggestions. */
export function Report({ report, onFiles, onBack }: Props) {
  return (
    <main className="report" aria-label="Report">
      <div className="report-inner">
        <header className="report-head">
          <div>
            <span className="report-eyebrow">Report · rules v{report.rulesVersion}</span>
            <h2>{report.challenge.title}</h2>
            <p className="muted report-sub">{report.outcome === "abandoned" ? "Abandoned" : "Finished"} attempt</p>
          </div>
          <div className="report-actions">
            <button onClick={onFiles}>Browse files</button>
            <button className="primary" onClick={onBack}>
              Back to challenges
            </button>
          </div>
        </header>

        <section className="report-summary" aria-label="Summary">
          <div className="summary-main">
            <h3 className="summary-line">
              <span className="num">{report.finalScore ? <CountUp to={report.finalScore.passed} /> : "–"}</span>
              <span className="of"> of {report.finalScore?.total ?? report.tickets.length} bugs fixed</span>
            </h3>
            <span className={`band band-${report.band.replace(" ", "-")}`}>{BAND_TEXT[report.band]}</span>
          </div>
          <ol className="strip" aria-label="Tickets">
            {report.tickets.map((t, i) => (
              <li key={t.id} className={`seg ${t.status}`} style={{ "--i": i } as React.CSSProperties} title={`${t.id}: ${t.status}`} />
            ))}
          </ol>
          <p className="band-rule">{report.bandRule}</p>
        </section>

        {report.notes.map((n) => (
          <div key={n} className="info-banner" role="note">
            {n}
          </div>
        ))}

        <section aria-labelledby="areas-h">
          <h3 id="areas-h">Scorecard</h3>
          <table className="areas">
            <thead>
              <tr>
                <th scope="col">Area</th>
                <th scope="col">Score</th>
                <th scope="col">Rule and evidence</th>
              </tr>
            </thead>
            <tbody>
              {report.areas.map((a, i) => (
                <AreaRow key={a.key} area={a} index={i} />
              ))}
            </tbody>
          </table>
          <p className="muted small-print">Scores come from fixed rules over your session (rules version {report.rulesVersion}); the same session always gives the same scores.</p>
        </section>

        <section aria-labelledby="assistant-h">
          <h3 id="assistant-h">Assistant</h3>
          {report.assistant?.enabled ? (
            <dl className="assist-facts">
              <dt>Provider</dt>
              <dd>{report.assistant.provider}</dd>
              <dt>Model</dt>
              <dd>
                <code>{report.assistant.modelId}</code> ({report.assistant.tier} tier)
              </dd>
              {(report.assistant.modelsUsed ?? []).length > 1 && (
                // The candidate switched model during the attempt: which model gave how many replies.
                <>
                  <dt>Models used</dt>
                  <dd>
                    {report.assistant.modelsUsed!.map((m, i) => (
                      <span key={m.modelId}>
                        {i > 0 && ", "}
                        <code>{m.modelId}</code> ({m.replies} {m.replies === 1 ? "reply" : "replies"})
                      </span>
                    ))}
                  </dd>
                </>
              )}
              <dt>Context</dt>
              <dd>{report.assistant.context === "current-file" ? "Current file only" : "Full repository"}</dd>
              <dt>Messages used</dt>
              <dd>
                {report.assistant.messageBudget === null ? `${report.assistant.messagesUsed} (no limit)` : `${report.assistant.messagesUsed} of ${report.assistant.messageBudget}`}
              </dd>
              <dt>Tokens used</dt>
              <dd>
                {report.assistant.tokens.total.toLocaleString("en")} ({report.assistant.tokens.input.toLocaleString("en")} in, {report.assistant.tokens.output.toLocaleString("en")} out)
              </dd>
            </dl>
          ) : (
            <p className="muted">No assistant in this round.</p>
          )}
        </section>

        <section aria-labelledby="tickets-h">
          <h3 id="tickets-h">Tickets</h3>
          <ol className="report-tickets">
            {report.tickets.map((t, i) => (
              <li key={t.id} className={`rt ${t.status}`} style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
                <div className="rt-head">
                  <span className={`rt-mark ${t.status}`} aria-hidden="true">
                    {t.status === "fixed" ? <CheckIcon width={12} height={12} /> : t.status === "missed" ? <MinusIcon width={12} height={12} /> : <HelpIcon width={12} height={12} />}
                  </span>
                  <span className="ticket-id">{t.id}</span>
                  <span className={`badge ${t.status === "fixed" ? "ok" : t.status === "missed" ? "bad" : "warn"}`}>{t.status === "fixed" ? "Fixed" : t.status === "missed" ? "Missed" : "Not known"}</span>
                  <span className="muted">{t.category}</span>
                </div>
                <p>{t.ticket}</p>
                <dl>
                  <dt>Where</dt>
                  <dd>
                    <code>{t.file}</code>
                  </dd>
                  <dt>Fix</dt>
                  <dd>{t.fix}</dd>
                  {t.explanation && (
                    <>
                      <dt>Your explanation</dt>
                      <dd>{t.explanation}</dd>
                    </>
                  )}
                </dl>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="sug-h">
          <h3 id="sug-h">What would help most</h3>
          {report.suggestions.length === 0 ? (
            <p className="muted">No suggestions: every scored area is at the top score.</p>
          ) : (
            <ol className="suggestions">
              {report.suggestions.map((s) => (
                <li key={s.area}>{s.text}</li>
              ))}
            </ol>
          )}
        </section>
        <p className="muted small-print">This report describes how the session went against fixed rules. It is not a hiring decision.</p>
      </div>
    </main>
  );
}
