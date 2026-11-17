import { useEffect, useRef, useState } from "react";
import type { RunResult } from "../api";

interface Props {
  running: boolean;
  output: string;
  result: RunResult | null;
  error: string | null;
}

const ANSI = /\u001b\[[0-9;]*m/g;

export function TestsPanel({ running, output, result, error }: Props) {
  const [view, setView] = useState<"results" | "output">("output");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const outRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (running) setView("output");
    else if (result?.status === "scored") setView("results");
  }, [running, result]);

  useEffect(() => {
    if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
  }, [output]);

  const failed = result?.tests.filter((t) => t.status === "failed") ?? [];
  const passed = result?.tests.filter((t) => t.status === "passed") ?? [];
  const regressions = new Set(result?.score?.regressions ?? []);
  const toggle = (name: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <section className="tests-pane" aria-label="Tests">
      {running && <div className="run-bar" aria-hidden="true" />}
      <div className="panel-head">
        <div className="seg">
          <button className={view === "results" ? "on" : ""} onClick={() => setView("results")}>
            Results{result ? ` (${failed.length} failed, ${passed.length} passed)` : ""}
          </button>
          <button className={view === "output" ? "on" : ""} onClick={() => setView("output")}>
            Output
          </button>
        </div>
        <span className="muted" role="status" aria-live="polite">
          {running ? "Running tests…" : result ? `Last run took ${(result.durationMs / 1000).toFixed(1)} s` : ""}
        </span>
      </div>
      {error && <div className="error-banner">{error}</div>}
      {result && result.status !== "scored" && (
        <div className="warn-banner">
          {result.status === "timeout" ? "Timed out. " : "Not scored. "}
          {result.message}
        </div>
      )}
      {result && result.protectedChanges.length > 0 && (
        <div className="info-banner" role="note">
          <span>
            Scored with the original tests. Your changes to{" "}
            {result.protectedChanges.map((c, i) => (
              <span key={c.path}>
                {i > 0 && ", "}
                <code>{c.path}</code> ({c.change})
              </span>
            ))}{" "}
            were not used and are still in your workspace. To run your version, use the terminal.
          </span>
        </div>
      )}
      {view === "output" ? (
        <pre className="output" ref={outRef}>
          {output.replace(ANSI, "") || (running ? "" : "Press Run tests to run the suite in the sandbox.")}
        </pre>
      ) : (
        <div className="results">
          {!result && <p className="muted pad">No results yet.</p>}
          {result?.fileErrors.map((f) => (
            <details key={f.file} className="test failed" open>
              <summary>
                <span className="mark">Error</span> {f.file} could not run
              </summary>
              <pre>{f.message}</pre>
            </details>
          ))}
          {failed.map((t, i) => (
            <div key={t.name} className="test failed" style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
              <button className="test-row" onClick={() => toggle(t.name)} aria-expanded={open.has(t.name)}>
                <span className="mark">Fail</span> {t.name}
                {result?.status === "scored" && regressions.has(t.name) && (
                  <span className="badge bad" title="This test passed at the start of the attempt">
                    regression
                  </span>
                )}
              </button>
              {open.has(t.name) && <pre>{t.message}</pre>}
            </div>
          ))}
          {passed.map((t, i) => (
            <div key={t.name} className="test passed" style={{ "--i": Math.min(failed.length + i, 12) } as React.CSSProperties}>
              <div className="test-row">
                <span className="mark">Pass</span> {t.name}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
