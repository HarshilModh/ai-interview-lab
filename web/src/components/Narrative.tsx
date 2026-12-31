import { Fragment, useEffect, useRef, useState } from "react";
import { api, type Judgement, type NarrativeParagraph, type NarrativeState } from "../api";
import { providerLabel } from "./chatModel";
import { citationPieces, missingCitations, VERDICT_TEXT } from "./narrativeModel";
import { replayHash } from "./replayModel";

/**
 * THE REPORT'S NARRATIVE: the model's reading of the session, written only when asked for.
 * The scores on the report stay the report's own; this text sits beside them and says whose it is.
 */

/** Requests under way, so leaving the report and coming back does not lose one or start another. */
const writing = new Map<string, Promise<NarrativeState>>();

export interface NarrativeView {
  state: NarrativeState | null;
  writing: boolean;
  error: string | null;
  onWrite: () => void;
}

export function useNarrative(attemptId: string): NarrativeView {
  const [state, setState] = useState<NarrativeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(attemptId);
  current.current = attemptId;

  // Show a request's outcome, unless the report on screen is now another attempt's.
  const follow = (id: string, request: Promise<NarrativeState>) => {
    setBusy(true);
    request.then(
      (s) => current.current === id && (setState(s), setBusy(false)),
      (e: Error) => current.current === id && (setError(e.message), setBusy(false)),
    );
  };

  useEffect(() => {
    setState(null);
    setError(null);
    setBusy(false);
    let stale = false;
    api.narrative(attemptId).then(
      // A write that finished meanwhile has newer state than this read.
      (s) => !stale && setState((now) => now ?? s),
      (e: Error) => !stale && setError(e.message),
    );
    const pending = writing.get(attemptId);
    if (pending) follow(attemptId, pending);
    return () => {
      stale = true;
    };
    // follow only uses setters and the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  const onWrite = () => {
    if (writing.has(attemptId)) return;
    setError(null);
    const request = api.writeNarrative(attemptId);
    writing.set(attemptId, request);
    void request.catch(() => {}).finally(() => writing.delete(attemptId));
    follow(attemptId, request);
  };

  return { state, writing: busy, error, onWrite };
}

/** A paragraph with its citations: an event in the log links to the replay, any other stays plain text. */
export function NarrativeText({ attemptId, paragraph }: { attemptId: string; paragraph: NarrativeParagraph }) {
  return (
    <p className="narrative-text">
      {citationPieces(paragraph).map((piece, i, all) => {
        if ("text" in piece) return piece.text;
        // Citations written one after another need a space to be told apart.
        const space = i > 0 && !("text" in all[i - 1]) ? " " : null;
        return (
          <Fragment key={i}>
            {space}
            {piece.found ? (
              <a className="cite" href={replayHash(attemptId, piece.seq)} aria-label={`Show event ${piece.seq} in the replay`}>
                #{piece.seq}
              </a>
            ) : (
              <span className="cite-missing" title="The session log has no such event">
                [#{piece.seq}]
              </span>
            )}
          </Fragment>
        );
      })}
    </p>
  );
}

/** An area's paragraph, under its fixed score and rule. */
export function AreaNote({ attemptId, paragraph }: { attemptId: string; paragraph: NarrativeParagraph | null }) {
  return (
    <div className="area-note">
      {paragraph ? <NarrativeText attemptId={attemptId} paragraph={paragraph} /> : <p className="muted narrative-text">No paragraph written.</p>}
    </div>
  );
}

const VERDICT_BADGE: Record<Judgement["verdict"], string> = { right: "ok", partly: "warn", wrong: "bad" };

/** What the candidate wrote about a fix and, once the narrative is written, the model's judgement of it. */
export function Explanation({ text, judgement }: { text: string; judgement: Judgement | undefined }) {
  return (
    <>
      <dt>Your explanation</dt>
      <dd>{text}</dd>
      {judgement && (
        <>
          <dt>The model's view</dt>
          <dd className="judgement">
            <span className={`badge ${VERDICT_BADGE[judgement.verdict]}`}>{VERDICT_TEXT[judgement.verdict]}</span> {judgement.text}
          </dd>
        </>
      )}
    </>
  );
}

/** The button, who would write, the overview and the label. */
export function NarrativeSection({ attemptId, state, writing: busy, error, onWrite }: NarrativeView & { attemptId: string }) {
  const narrative = state?.narrative ?? null;
  const writer = state?.writer;
  const missing = narrative ? missingCitations(narrative) : 0;
  return (
    <section className="narrative" aria-labelledby="narrative-h">
      <h3 id="narrative-h">Narrative</h3>
      {narrative && (
        <>
          <NarrativeText attemptId={attemptId} paragraph={narrative.overview} />
          <p className="muted small-print">
            Written by {providerLabel(narrative.provider)} (<code>{narrative.modelId}</code>). It is the model's reading of your session, not
            part of the scoring: the scores come from fixed rules.
          </p>
          {missing > 0 && (
            <p className="narrative-warn" role="note">
              {missing === 1 ? "1 event it cites is" : `${missing} events it cites are`} not in the log.
            </p>
          )}
        </>
      )}
      {error && (
        <div className="error-banner" role="alert">
          {error}
          {narrative && " The narrative above is the one saved before."}
        </div>
      )}
      {!state && !error && <p className="muted">Checking…</p>}
      {state && (
        <div className="narrative-actions">
          <button className={narrative ? "" : "primary"} onClick={onWrite} disabled={busy || !writer?.available} aria-describedby="narrative-note">
            {busy ? "Writing…" : narrative ? "Rewrite" : "Write the narrative"}
          </button>
          <p id="narrative-note" className="muted small-print" role="status">
            {busy
              ? "Writing the narrative. This can take a minute."
              : writer?.available
                ? `${providerLabel(writer.provider)} (${writer.modelId}) writes it with your key. It also judges your explanations. It is sent your scores, your explanations with the correct fixes, and a summary of your session log, including your prompts and terminal commands, not your files.`
                : `It cannot be written now: ${writer?.reason ?? ""}`}
          </p>
        </div>
      )}
    </section>
  );
}
