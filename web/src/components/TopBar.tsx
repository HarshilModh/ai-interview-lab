import type { Attempt } from "../api";
import type { ThemeName } from "../theme/tokens";
import { ChatIcon, SlidersIcon } from "./Icons";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

interface Props {
  attempt: Attempt;
  engineUp: boolean;
  running: boolean;
  theme: ThemeName;
  onToggleTheme: () => void;
  onRun: () => void;
  onFinish: () => void;
  onBack: () => void;
  onOpenSettings: () => void;
}

export function TopBar({ attempt, engineUp, running, theme, onToggleTheme, onRun, onFinish, onBack, onOpenSettings }: Props) {
  const ended = attempt.status === "ended";
  const finishing = attempt.status === "finishing";
  const frozen = ended || finishing;
  const score = attempt.score;
  const sandboxUp = !frozen && engineUp && attempt.sandbox === "running";
  const sandboxLabel = frozen ? "Sandbox removed" : sandboxUp ? "Sandbox running" : "Sandbox not running";
  const total = score?.total ?? attempt.bugCount;
  const passed = score?.passed ?? 0;
  const assistant = attempt.assistant;
  return (
    <header className="topbar">
      <div className="topbar-title">
        <a href="#" className="topbar-home" aria-label="Rehearse, back to challenges" title="Back to challenges">
          <Logo size={22} />
        </a>
        <h1>{attempt.title}</h1>
        <span className="muted">{attempt.stack}</span>
      </div>
      <div className="topbar-right">
        <span className="status" title={sandboxLabel}>
          <span className={`dot ${sandboxUp ? "ok" : frozen ? "off" : "bad"}`} aria-hidden />
          <span className="status-label">{sandboxLabel}</span>
        </span>
        {score && score.regressions.length > 0 && (
          <span className="badge bad" title={score.regressions.join("\n")}>
            {score.regressions.length} regression{score.regressions.length === 1 ? "" : "s"}
          </span>
        )}
        <span className="score" data-testid="score">
          <span>{frozen ? "Final score" : "Score"}</span>
          <span className="score-segs" aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={i < passed ? "on" : ""} />
            ))}
          </span>
          <strong key={score ? `${passed}/${total}` : "none"} className="tick" aria-label={score ? `${passed} of ${total} fixed` : "not scored yet"}>
            {score ? `${passed} / ${total}` : `– / ${total}`}
          </strong>
        </span>
        {assistant.enabled && (
          <span className={`assist-left ${assistant.messagesLeft === 0 ? "zero" : ""}`} data-testid="messages-left">
            <ChatIcon width={13} height={13} />
            <span className="assist-label">Messages left</span>
            {assistant.messagesLeft === null ? (
              // An attempt started with no message limit.
              <strong aria-label="No limit on assistant messages">No limit</strong>
            ) : (
              <strong aria-label={`${assistant.messagesLeft} of ${assistant.messageBudget} assistant messages left`}>
                {assistant.messagesLeft} / {assistant.messageBudget}
              </strong>
            )}
          </span>
        )}
        {assistant.enabled && !frozen && (
          <button type="button" className="icon-button" onClick={onOpenSettings} aria-label="Assistant settings" title="Assistant settings">
            <SlidersIcon width={16} height={16} />
          </button>
        )}
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        {ended ? (
          <button onClick={onBack}>Back to challenges</button>
        ) : finishing ? (
          <span className="muted">Explain step</span>
        ) : (
          <>
            <button className="primary" onClick={onRun} disabled={running || !engineUp}>
              {running ? "Running…" : "Run tests"}
            </button>
            <button onClick={onFinish} disabled={running || !engineUp}>
              Finish
            </button>
          </>
        )}
      </div>
    </header>
  );
}
