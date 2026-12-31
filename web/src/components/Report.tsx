import type { Narrative, NarrativeParagraph, Report as ReportData, ReportArea, ReportFlaws, ReportStage } from "../api";
import { CountUp } from "./CountUp";
import { CheckIcon, HelpIcon, MinusIcon } from "./Icons";
import { AreaNote, Explanation, NarrativeSection, useNarrative } from "./Narrative";
import { explanationSummary } from "./narrativeModel";
import { replayHash } from "./replayModel";
import { mayBeWrongNote } from "./rounds";
import { TaskText } from "./TaskText";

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

/** A link into the replay at the event behind a piece of feedback; nothing when there is none. */
function ReplayLink({ attemptId, seq, about }: { attemptId: string; seq: number | null | undefined; about: string }) {
  if (seq === null || seq === undefined) return null;
  return (
    <a className="replay-link" href={replayHash(attemptId, seq)} aria-label={`Show ${about} in the replay`}>
      Show in replay
    </a>
  );
}

function AreaRow({ area, index, attemptId, seq, note }: {
  area: ReportArea;
  index: number;
  attemptId: string;
  seq?: number;
  /** The narrative's paragraph; null when a narrative exists but skipped this area, undefined with none. */
  note?: NarrativeParagraph | null;
}) {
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
            <ReplayLink attemptId={attemptId} seq={seq} about={area.label} />
            {note !== undefined && <AreaNote attemptId={attemptId} paragraph={note} />}
          </>
        )}
      </td>
    </tr>
  );
}

const OUTCOME_TEXT: Record<ReportFlaws["flaws"][number]["outcome"], string> = {
  "not-applied": "Not applied",
  caught: "Applied, then removed",
  shipped: "Kept in the final code",
  untrackable: "Could not be tracked",
};

/** The planted-flaw section of a fallible round: each flaw, what became of it, and the counts. */
function PlantedFlaws({ flaws }: { flaws: ReportFlaws }) {
  return (
    <section aria-labelledby="flaws-h">
      <h3 id="flaws-h">Planted flaws</h3>
      <dl className="assist-facts">
        <dt>Prompts drawn</dt>
        <dd className="flaw-count">{flaws.drawnTurns}</dd>
        <dt>Flaws planted</dt>
        <dd className="flaw-count">
          {flaws.planted}
          {flaws.untrackable > 0 && <span className="muted"> ({flaws.untrackable} could not be tracked)</span>}
        </dd>
        <dt>Drawn, none recorded</dt>
        <dd className="flaw-count">{flaws.drawnWithoutFlaw}</dd>
      </dl>
      {flaws.flaws.length > 0 && (
        <ol className="flaw-list">
          {flaws.flaws.map((f, i) => (
            <li key={i} className={`flaw ${f.outcome}`}>
              <div className="flaw-head">
                <span className="mono flaw-min">{f.minute} min</span>
                <span className="flaw-kind">{f.kind.replace(/-/g, " ")}</span>
                <span className={`flaw-outcome ${f.outcome}`}>{OUTCOME_TEXT[f.outcome]}</span>
              </div>
              <p className="flaw-summary">
                <code>{f.file}</code> {f.summary}
              </p>
              {(f.outcome === "caught" || f.outcome === "shipped") && (
                <p className="muted flaw-how">
                  {f.via === "paste" ? "Pasted from the reply" : "Typed or edited in"}; {f.testedAfter ? "tests were run after it" : "no test run after it"}.
                </p>
              )}
              {f.outcome === "untrackable" && f.reason && <p className="muted flaw-how">{f.reason}.</p>}
              <div className="flaw-diff">
                <pre className="del" aria-label="What the assistant wrote">{f.flawed}</pre>
                <pre className="add" aria-label="What it should be">{f.correct}</pre>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="muted small-print">{flaws.disclaimer}</p>
    </section>
  );
}

// A stage's status in the words of the report, and in the classes the tickets already have.
const STAGE_STATUS: Record<ReportStage["status"], { text: string; mark: string; badge: string }> = {
  passed: { text: "Passed", mark: "fixed", badge: "ok" },
  "not passed": { text: "Not passed", mark: "missed", badge: "bad" },
  unknown: { text: "Not known", mark: "unknown", badge: "warn" },
  "not reached": { text: "Not reached", mark: "unreached", badge: "" },
};

/** The stages of a staged round, in place of the tickets. One that was not reached is only a number. */
function Stages({ stages, report, narrative }: { stages: ReportStage[]; report: ReportData; narrative: Narrative | null | undefined }) {
  return (
    <section aria-labelledby="stages-h">
      <h3 id="stages-h">Stages</h3>
      <ol className="report-tickets">
        {stages.map((s, i) => {
          const status = STAGE_STATUS[s.status];
          return (
            <li key={s.number} className={`rt ${status.mark}`} style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
              <div className="rt-head">
                <span className={`rt-mark ${status.mark}`} aria-hidden="true">
                  {s.status === "passed" ? <CheckIcon width={12} height={12} /> : s.status === "unknown" ? <HelpIcon width={12} height={12} /> : <MinusIcon width={12} height={12} />}
                </span>
                <span className="ticket-id">Stage {s.number}</span>
                <span className={`badge ${status.badge}`}>{status.text}</span>
                {s.status !== "not reached" && <ReplayLink attemptId={report.attemptId} seq={report.links?.stages?.[`S${s.number}`]} about={`stage ${s.number}`} />}
              </div>
              {s.status !== "not reached" && (
                <>
                  <p>{s.title}</p>
                  <details className="stage-task">
                    <summary>What stage {s.number} asked for</summary>
                    <TaskText text={s.task} />
                  </details>
                  <dl>
                    <dt>Intended approach</dt>
                    <dd>{s.approach}</dd>
                    {s.explanation && <Explanation text={s.explanation} judgement={narrative?.explanations?.find((j) => j.id === `S${s.number}`)} />}
                  </dl>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The report of an ended attempt: score, band, areas with their rule and evidence, tickets (or stages) and suggestions. */
export function Report({ report, onFiles, onBack }: Props) {
  const narrative = useNarrative(report.attemptId);
  const written = narrative.state?.narrative;
  // One segment per ticket or, in a staged round, per stage.
  const strip = report.stages
    ? report.stages.map((s) => ({ key: String(s.number), tone: STAGE_STATUS[s.status].mark, text: `Stage ${s.number}: ${s.status}` }))
    : report.tickets.map((t) => ({ key: t.id, tone: t.status, text: `${t.id}: ${t.status}` }));
  return (
    <main className="report" aria-label="Report">
      <div className="report-inner">
        <header className="report-head">
          <div>
            <span className="report-eyebrow">Report · rules v{report.rulesVersion}</span>
            <h2>{report.challenge.title}</h2>
            <p className="muted report-sub">
              {report.challenge.stack && <>{report.challenge.stack}{" · "}</>}
              {report.outcome === "abandoned" ? "Abandoned attempt" : report.timeRanOut ? "Finished when time ran out" : "Finished attempt"}
              {report.template && (
                <>
                  {" · "}
                  {report.template.name}
                  {report.template.timeLimitMin === null ? " (no time limit)" : ` (${report.template.timeLimitMin} min)`}
                </>
              )}
            </p>
          </div>
          <div className="report-actions">
            <button onClick={() => (window.location.hash = replayHash(report.attemptId))}>Replay</button>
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
              <span className="of"> of {report.finalScore?.total ?? strip.length} {report.stages ? "stages passed" : "bugs fixed"}</span>
            </h3>
            <span className={`band band-${report.band.replace(" ", "-")}`}>{BAND_TEXT[report.band]}</span>
          </div>
          <ol className="strip" aria-label={report.stages ? "Stages" : "Tickets"}>
            {strip.map((s, i) => (
              <li key={s.key} className={`seg ${s.tone}`} style={{ "--i": i } as React.CSSProperties} title={s.text} />
            ))}
          </ol>
          <p className="band-rule">{report.bandRule}</p>
        </section>

        {report.notes.map((n) => (
          <div key={n} className="info-banner" role="note">
            {n}
          </div>
        ))}

        <NarrativeSection attemptId={report.attemptId} {...narrative} />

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
                <AreaRow
                  key={a.key}
                  // What reports saved earlier say here ("when a judge is available") is no longer true.
                  area={a.key === "explanation" ? { ...a, reason: explanationSummary(report, written) } : a}
                  index={i}
                  attemptId={report.attemptId}
                  seq={report.links?.areas[a.key]?.[0]}
                  note={written ? (written.areas.find((p) => p.key === a.key) ?? null) : undefined}
                />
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
          {report.assistant?.enabled && report.template?.mayBeWrong !== undefined && (
            <p className={`tpl-wrong${report.template.mayBeWrong ? " fallible" : ""}`}>{mayBeWrongNote(report.template.mayBeWrong)}</p>
          )}
        </section>

        {report.plantedFlaws && <PlantedFlaws flaws={report.plantedFlaws} />}

        {report.stages ? (
          <Stages stages={report.stages} report={report} narrative={written} />
        ) : (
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
                  <ReplayLink attemptId={report.attemptId} seq={report.links?.tickets[t.id]} about={`ticket ${t.id}`} />
                </div>
                <p>{t.ticket}</p>
                <dl>
                  <dt>Where</dt>
                  <dd>
                    <code>{t.file}</code>
                  </dd>
                  <dt>Fix</dt>
                  <dd>{t.fix}</dd>
                  {t.explanation && <Explanation text={t.explanation} judgement={written?.explanations?.find((j) => j.id === t.id)} />}
                </dl>
              </li>
            ))}
          </ol>
        </section>
        )}

        <section aria-labelledby="sug-h">
          <h3 id="sug-h">What would help most</h3>
          {report.suggestions.length === 0 ? (
            <p className="muted">No suggestions: every scored area is at the top score.</p>
          ) : (
            <ol className="suggestions">
              {report.suggestions.map((s, i) => (
                <li key={s.area}>
                  {s.text}
                  <ReplayLink attemptId={report.attemptId} seq={report.links?.suggestions[i]?.[0]} about={`suggestion ${i + 1}`} />
                </li>
              ))}
            </ol>
          )}
        </section>
        <p className="muted small-print">This report describes how the session went against fixed rules. It is not a hiring decision.</p>
      </div>
    </main>
  );
}
