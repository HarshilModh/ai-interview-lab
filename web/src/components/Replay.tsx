import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type ReplayFile, type ReplayFileContent, type ReplayStep, type Timeline } from "../api";
import { monaco } from "../monaco";
import type { ThemeName } from "../theme/tokens";
import { TurnView } from "./ChatPanel";
import { EditorTabs } from "./EditorTabs";
import { FileTypeIcon } from "./Icons";
import { answerLabel, chatAt, fileOfStep, lanesFor, latestRunAt, markerTone, replayHash, reportHash, resolveStep, terminalAt } from "./replayModel";

interface Props {
  attemptId: string;
  /** The step the URL asked for. A new object each time the URL changes. */
  request: { at: number | null };
  theme: ThemeName;
}

const CACHE_LIMIT = 200;
/** Remember what was fetched: the attempt has ended, so a step's files never change. */
function useCached<T>(load: (key: string) => Promise<T>) {
  const cache = useRef(new Map<string, T>());
  return useCallback(
    async (key: string): Promise<T> => {
      const hit = cache.current.get(key);
      if (hit !== undefined) return hit;
      const value = await load(key);
      cache.current.set(key, value);
      if (cache.current.size > CACHE_LIMIT) cache.current.delete(cache.current.keys().next().value!);
      return value;
    },
    [load],
  );
}

const noop = () => {};

/**
 * THE REPLAY OF AN ENDED ATTEMPT: a scrubber over the session log, and the files, chat,
 * test results and terminal commands as they were at the current step. Read-only.
 */
export function Replay({ attemptId, request, theme }: Props) {
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  /** The requested event number, when the log has no such step. */
  const [missed, setMissed] = useState<number | null>(null);
  const [files, setFiles] = useState<ReplayFile[]>([]);
  /** The file the candidate chose, or the one the last file event was about. */
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState<ReplayFileContent | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    api.replay(attemptId).then(
      (t) => !stale && setTimeline(t),
      (e: Error) => !stale && setError(e.message),
    );
    return () => {
      stale = true;
      // The replay's editor models are its own; drop them once the screen is gone.
      setTimeout(() => monaco.editor.getModels().forEach((m) => m.uri.path.startsWith(`/replay-${attemptId}-`) && m.dispose()), 0);
    };
  }, [attemptId]);

  const steps = timeline?.steps ?? [];
  const step: ReplayStep | undefined = index === null ? undefined : steps[index];
  const seq = step?.seq ?? null;

  // Open at the step the URL names.
  useEffect(() => {
    if (!timeline) return;
    const found = resolveStep(timeline.steps, request.at);
    setIndex(found.index);
    setMissed(found.missed ? request.at : null);
  }, [timeline, request]);

  // Keep the step in the URL without adding history entries, so back returns to the report.
  useEffect(() => {
    if (seq !== null) window.history.replaceState(window.history.state, "", replayHash(attemptId, seq));
  }, [attemptId, seq]);

  const go = useCallback(
    (to: number) => {
      setMissed(null);
      setIndex((current) => (timeline ? Math.max(0, Math.min(timeline.steps.length - 1, to)) : current));
    },
    [timeline],
  );

  // Arrow keys step, Home and End jump to the ends. The editor, form fields and the
  // scrubber (a range input, which already does this) keep their own keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (index === null || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if ((e.target as HTMLElement | null)?.closest?.(".monaco-editor, input, textarea, select, [role='separator']")) return;
      const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: steps.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      go(to);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, steps.length, go]);

  // A save, paste or opened file shows that file.
  useEffect(() => {
    const path = fileOfStep(step);
    if (path) setPicked(path);
  }, [step]);

  const loadFiles = useCallback((at: string) => api.replayFiles(attemptId, Number(at)).then((r) => r.files), [attemptId]);
  const loadFile = useCallback(
    (key: string) => api.replayFile(attemptId, Number(key.slice(0, key.indexOf("|"))), key.slice(key.indexOf("|") + 1)),
    [attemptId],
  );
  const cachedFiles = useCached(loadFiles);
  const cachedFile = useCached(loadFile);

  useEffect(() => {
    if (seq === null) return;
    let stale = false;
    cachedFiles(String(seq)).then(
      (f) => !stale && setFiles(f),
      (e: Error) => !stale && setError(e.message),
    );
    return () => {
      stale = true;
    };
  }, [seq, cachedFiles]);

  const path = picked ?? files[0]?.path ?? null;
  useEffect(() => {
    if (seq === null || path === null) {
      setView(null);
      return;
    }
    let stale = false;
    cachedFile(`${seq}|${path}`).then(
      (f) => !stale && (setView(f), setViewError(null)),
      () => !stale && (setView(null), setViewError(`${path} is not in the repository at this step.`)),
    );
    return () => {
      stale = true;
    };
  }, [seq, path, cachedFile]);

  const turns = useMemo(() => (timeline && index !== null ? chatAt(timeline.steps, index) : []), [timeline, index]);
  const lastRun = timeline && index !== null ? latestRunAt(timeline.steps, index) : null;
  const commands = timeline && index !== null ? terminalAt(timeline.steps, index) : [];
  const lanes = useMemo(() => (timeline ? lanesFor(timeline) : []), [timeline]);

  // The newest message and command stay in sight as the step moves.
  const chatRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = termRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [commands.length]);
  useEffect(() => {
    const el = chatRef.current;
    if (!el) return;
    const toEnd = () => {
      el.scrollTop = el.scrollHeight;
    };
    toEnd();
    // A code block grows once it has been coloured, after this effect has run.
    const grown = new ResizeObserver(toEnd);
    for (const child of el.children) grown.observe(child);
    return () => grown.disconnect();
  }, [turns]);

  if (error) {
    return (
      <main className="replay" aria-label="Replay">
        <div className="error-banner" role="alert">
          {error}
          <a href={reportHash(attemptId)}>Back to the report</a>
        </div>
      </main>
    );
  }
  if (!timeline || index === null || !step) {
    return (
      <div className="report-loading" role="status" aria-label="Loading the replay">
        <span className="skeleton w50" />
        <span className="skeleton w100 tall" />
      </div>
    );
  }

  const at = (i: number) => (steps.length < 2 ? 0 : (i / (steps.length - 1)) * 100);
  const shown = view && view.path === path ? view : null;
  const failed = lastRun?.run.tests.filter((t) => t.status === "failed") ?? [];
  const passed = lastRun?.run.tests.filter((t) => t.status === "passed") ?? [];

  return (
    <main className="replay" aria-label="Replay">
      <header className="replay-bar replay-panel">
        <div className="replay-top">
          <a href={reportHash(attemptId)}>← Report</a>
          <div className="replay-step" role="status" aria-live="polite">
            <span className="mono replay-count">
              {index + 1} / {steps.length} · {step.minute} min
            </span>
            <strong title={step.label}>{step.label}</strong>
          </div>
          <div className="replay-buttons">
            <button onClick={() => go(index - 1)} disabled={index === 0} title="Previous event (left arrow)">
              Previous
            </button>
            <button onClick={() => go(index + 1)} disabled={index === steps.length - 1} title="Next event (right arrow)">
              Next
            </button>
          </div>
        </div>
        {missed !== null && (
          <p className="replay-note warn" role="alert">
            Event {missed} was not found, so the replay opened at the nearest earlier one.
          </p>
        )}
        {timeline.migrated && <p className="replay-note">The log starts partway through: this attempt was upgraded from an older layout.</p>}
        <div className="replay-lanes">
          {lanes.map((lane) => (
            <div key={lane.key} className="replay-lane">
              <span className="replay-lane-label">{lane.label}</span>
              <div className="replay-track">
                {steps.map((s, i) =>
                  (lane.kinds as readonly string[]).includes(s.kind) ? (
                    <button
                      key={s.seq}
                      className={`replay-mark k-${s.kind} ${markerTone(s, timeline.staged)}${i === index ? " on" : ""}`}
                      style={{ left: `${at(i)}%` }}
                      // Reached with the arrow keys and the slider, so not one tab stop each.
                      tabIndex={-1}
                      aria-label={`${s.label}, minute ${s.minute}`}
                      title={`${s.label} (${s.minute} min)`}
                      onClick={() => go(i)}
                    />
                  ) : null,
                )}
                <span className="replay-head" style={{ left: `${at(index)}%` }} aria-hidden="true" />
              </div>
            </div>
          ))}
          <div className="replay-lane">
            <span className="replay-lane-label">Step</span>
            <input
              type="range"
              className="replay-range"
              min={0}
              max={steps.length - 1}
              value={index}
              aria-label="Replay position"
              aria-valuetext={`${step.label}, minute ${step.minute}`}
              onChange={(e) => go(Number(e.target.value))}
            />
          </div>
        </div>
        {step.kind === "explain" && !step.data.skipped && (
          <ul className="replay-answers">
            {Object.entries(step.data.answers).map(([ticket, text]) => (
              <li key={ticket}>
                <strong>{answerLabel(ticket)}</strong> {text || <span className="muted">no answer</span>}
              </li>
            ))}
          </ul>
        )}
        {step.kind === "flaw" && <p className="replay-note">{step.data.summary}</p>}
      </header>

      <div className="replay-body">
        <nav className="replay-files replay-panel" aria-label="Changed files">
          <div className="panel-head">Changed files</div>
          {files.length === 0 ? (
            <p className="muted pad">No file differs from the start at this step.</p>
          ) : (
            <ul>
              {files.map((f) => (
                <li key={f.path}>
                  <button className={`tree-row${f.path === path ? " active" : ""}`} onClick={() => setPicked(f.path)} title={f.path}>
                    <FileTypeIcon name={f.path} />
                    {/* The box is right-to-left so a long path loses its start; bdi keeps the path itself in order. */}
                    <span className={`replay-path ${f.change}`}>
                      <bdi dir="ltr">{f.path}</bdi>
                    </span>
                    <span className="replay-change">{f.change}</span>
                  </button>
                  {step.kind === "run" && f.since === step.seq && <span className="muted replay-found">found at this run</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="muted replay-note">Files show what was saved and what each test run found. Typing between saves is not replayed.</p>
        </nav>

        <div className="center replay-center">
          {shown?.content !== null && shown !== null ? (
            <EditorTabs
              // A file's content at a step depends only on the step that wrote it: one model per version.
              attemptId={`replay-${attemptId}-${shown.since ?? 0}`}
              tabs={[shown.path]}
              activePath={shown.path}
              buffers={{ [shown.path]: { saved: shown.content, current: shown.content, version: null } }}
              readOnly
              onSelect={noop}
              onClose={noop}
              onChange={noop}
              onSave={noop}
              onPaste={noop}
              onSelection={noop}
              theme={theme}
            />
          ) : (
            <section className="editor replay-empty">
              <p className="muted">
                {viewError && !shown
                  ? viewError
                  : shown?.change === "deleted"
                    ? `${shown.path} is deleted at this step.`
                    : shown && !shown.kept
                      ? `${shown.path} changed, but its content was too large to keep.`
                      : path === null
                        ? "No file has changed yet."
                        : "Loading…"}
              </p>
            </section>
          )}
          <section className="replay-terminal replay-panel" aria-label="Terminal commands">
            <div className="panel-head">Terminal</div>
            <div className="replay-scroll" ref={termRef}>
              {commands.length === 0 ? (
                <p className="muted pad">No command run yet.</p>
              ) : (
                <ol>
                  {commands.map((c) => (
                    <li key={c.seq}>
                      <code>$ {c.command}</code>
                      {c.exitStatus !== null && c.exitStatus !== 0 && <span className="badge bad">exit {c.exitStatus}</span>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        </div>

        <div className="replay-side">
          <section className="replay-chat replay-panel" aria-label="Chat">
            <div className="panel-head">Chat</div>
            <div className="chat-log" ref={chatRef} tabIndex={0}>
              {turns.length === 0 ? (
                <p className="muted">No prompt sent yet.</p>
              ) : (
                turns.map((t) => <TurnView key={t.turn.key} turn={t.turn} awaiting={t.awaiting} onOpenSettings={noop} />)
              )}
            </div>
          </section>
          <section className="replay-tests replay-panel" aria-label="Test results">
            <div className="panel-head">
              Tests
              {lastRun && (
                <span className="muted">
                  {lastRun.run.final ? "final run" : "run"} at {lastRun.minute} min
                  {lastRun.run.passed !== null && `: ${lastRun.run.passed} of ${lastRun.run.total} ${timeline.staged ? "stages " : ""}passing`}
                </span>
              )}
            </div>
            <div className="results">
              {!lastRun && <p className="muted pad">No test run yet.</p>}
              {lastRun && lastRun.run.status !== "scored" && (
                <p className="muted pad">{lastRun.run.status === "timeout" ? "The run was stopped for taking too long." : "The tests could not run."}</p>
              )}
              {failed.map((t) => (
                <div key={t.name} className="test failed">
                  <div className="test-row">
                    <span className="mark">Fail</span> {t.name}
                    {lastRun?.run.regressions.includes(t.name) && <span className="badge bad">regression</span>}
                  </div>
                </div>
              ))}
              {passed.map((t) => (
                <div key={t.name} className="test passed">
                  <div className="test-row">
                    <span className="mark">Pass</span> {t.name}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
