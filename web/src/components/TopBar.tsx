import type { Attempt } from "../api";

interface Props {
  attempt: Attempt;
  engineUp: boolean;
  running: boolean;
  onRun: () => void;
  onEnd: () => void;
  onBack: () => void;
}

export function TopBar({ attempt, engineUp, running, onRun, onEnd, onBack }: Props) {
  const ended = attempt.status === "ended";
  const score = attempt.score;
  const sandboxUp = !ended && engineUp && attempt.sandbox === "running";
  const sandboxLabel = ended ? "Sandbox removed" : sandboxUp ? "Sandbox running" : "Sandbox not running";
  return (
    <header className="topbar">
      <div className="topbar-title">
        <strong>{attempt.title}</strong>
        <span className="muted">{attempt.stack}</span>
      </div>
      <div className="topbar-right">
        <span className="status" title={sandboxLabel}>
          <span className={`dot ${sandboxUp ? "ok" : ended ? "off" : "bad"}`} aria-hidden />
          {sandboxLabel}
        </span>
        {score && score.regressions.length > 0 && (
          <span className="badge bad" title={score.regressions.join("\n")}>
            {score.regressions.length} regression{score.regressions.length === 1 ? "" : "s"}
          </span>
        )}
        <span className="score" aria-label="score" data-testid="score">
          {ended ? "Final score " : "Score "}
          <strong>{score ? `${score.passed} / ${score.total}` : `– / ${attempt.bugCount}`}</strong>
        </span>
        {ended ? (
          <button onClick={onBack}>Back to challenges</button>
        ) : (
          <>
            <button className="primary" onClick={onRun} disabled={running || !engineUp}>
              {running ? "Running…" : "Run Tests"}
            </button>
            <button onClick={onEnd} disabled={running}>
              End attempt
            </button>
          </>
        )}
      </div>
    </header>
  );
}
