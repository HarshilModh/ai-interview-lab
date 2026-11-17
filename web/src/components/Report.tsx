import type { Report as ReportData, ReportArea } from "../api";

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
        <span key={i} className={i <= score ? "on" : ""} />
      ))}
    </span>
  );
}

function AreaRow({ area }: { area: ReportArea }) {
  return (
    <tr className={area.score === null ? "not-scored" : ""}>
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
  const score = report.finalScore ? `${report.finalScore.passed} of ${report.finalScore.total}` : "no scored run";
  return (
    <main className="report" aria-label="Report">
      <div className="report-inner">
        <header className="report-head">
          <div>
            <p className="eyebrow">{report.outcome === "abandoned" ? "Abandoned attempt" : "Finished attempt"}</p>
            <h2>{report.challenge.title}</h2>
          </div>
          <div className="report-actions">
            <button onClick={onFiles}>Browse files</button>
            <button className="primary" onClick={onBack}>
              Back to challenges
            </button>
          </div>
        </header>

        <section className="report-summary" aria-label="Summary">
          <div>
            <span className="label">Bugs fixed</span>
            <strong className="big">{score}</strong>
          </div>
          <div>
            <span className="label">Readiness</span>
            <strong className={`band band-${report.band.replace(" ", "-")}`}>{BAND_TEXT[report.band]}</strong>
          </div>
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
              {report.areas.map((a) => (
                <AreaRow key={a.key} area={a} />
              ))}
            </tbody>
          </table>
          <p className="muted small-print">Scores come from fixed rules over your session (rules version {report.rulesVersion}); the same session always gives the same scores.</p>
        </section>

        <section aria-labelledby="tickets-h">
          <h3 id="tickets-h">Tickets</h3>
          <ol className="report-tickets">
            {report.tickets.map((t) => (
              <li key={t.id} className={`rt ${t.status}`}>
                <div className="rt-head">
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
