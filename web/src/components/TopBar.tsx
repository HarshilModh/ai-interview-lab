import type { Attempt } from "../api";
import type { ThemeName } from "../theme/tokens";
import { AccountMenu, type Account } from "./AccountMenu";
import { ChatIcon, ClockIcon, HelpIcon, SlidersIcon } from "./Icons";
import { countdownState, formatCountdown, scoreWords } from "./rounds";
import { Logo } from "./Logo";
import { SnowToggle, type SnowSwitch } from "./Snow";
import { ThemeToggle } from "./ThemeToggle";

interface Props {
  attempt: Attempt;
  /** Seconds left in a timed round, counted down by the page; null when the round is not timed. */
  secondsLeft: number | null;
  /** The time ran out and the server is finishing the attempt. */
  timeUp: boolean;
  engineUp: boolean;
  running: boolean;
  theme: ThemeName;
  onToggleTheme: () => void;
  /** Snow over the workspace; the switch is not shown once the round has ended. */
  snow: SnowSwitch;
  /** Opens the tour of the workspace, while the round can be worked on. */
  onTour: () => void;
  /** Who plays, in hosted mode. */
  account?: Account | null;
  /** Asked before a link of the account menu leaves the round. */
  mayLeave?: () => boolean;
  onRun: () => void;
  onFinish: () => void;
  onBack: () => void;
  onOpenSettings: () => void;
}

export function TopBar({ attempt, secondsLeft, timeUp, engineUp, running, theme, onToggleTheme, snow, onTour, account, mayLeave, onRun, onFinish, onBack, onOpenSettings }: Props) {
  const ended = attempt.status === "ended";
  const finishing = attempt.status === "finishing";
  const frozen = ended || finishing;
  const score = attempt.score;
  const sandboxUp = !frozen && engineUp && attempt.sandbox === "running";
  const timeUsed = !frozen && !!attempt.sandboxTimeUp;
  const sandboxLabel = frozen ? "Sandbox removed" : timeUsed ? "Sandbox time used up" : sandboxUp ? "Sandbox running" : "Sandbox not running";
  const { passed, total, unit, spoken } = scoreWords(attempt);
  const assistant = attempt.assistant;
  const clock = secondsLeft === null ? null : timeUp ? "up" : countdownState(secondsLeft);
  return (
    <header className="topbar">
      <div className="topbar-title">
        <a href="#" className="topbar-home" aria-label="Rehearse, back to challenges" title="Back to challenges">
          <Logo size={28} />
        </a>
        <h1>{attempt.title}</h1>
        <span className="topbar-stack" title={attempt.stack}>{attempt.stackName ?? attempt.stack}</span>
      </div>
      <div className="topbar-right">
        <span className="status" title={sandboxLabel}>
          <span className={`dot ${sandboxUp ? "ok" : frozen || timeUsed ? "off" : "bad"}`} aria-hidden />
          <span className="status-label">{sandboxLabel}</span>
        </span>
        {clock && !frozen && (
          <span
            className={`countdown ${clock}`}
            role="timer"
            aria-live={clock === "normal" ? "off" : "polite"}
            title={clock === "up" ? "Time is up. The attempt is being finished." : "When it reaches zero the attempt finishes by itself."}
            data-testid="countdown"
            data-tour="clock"
          >
            <ClockIcon width={13} height={13} />
            <span className="countdown-label">{clock === "up" ? "Time is up" : "Time left"}</span>
            {clock !== "up" && <strong aria-label={`${formatCountdown(secondsLeft!)} left`}>{formatCountdown(secondsLeft!)}</strong>}
          </span>
        )}
        {score && score.regressions.length > 0 && (
          <span className="badge bad" title={score.regressions.join("\n")}>
            {score.regressions.length} regression{score.regressions.length === 1 ? "" : "s"}
          </span>
        )}
        <span className="score" data-testid="score">
          <span>{frozen ? "Final score" : "Score"}</span>
          <span className="score-segs" aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={i < (passed ?? 0) ? "on" : ""} />
            ))}
          </span>
          <strong key={score ? `${passed}/${total}` : "none"} className="tick" aria-label={spoken}>
            {passed ?? "–"}
            {unit ? <span className="score-word"> of </span> : " / "}
            {total}
            {unit && <span className="score-word"> {unit}</span>}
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
        {!frozen && (
          <button type="button" className="icon-button" onClick={onTour} aria-label="Show me around" title="Show me around">
            <HelpIcon width={16} height={16} />
          </button>
        )}
        {!ended && <SnowToggle snow={snow} />}
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        {ended ? (
          <button onClick={onBack}>Back to challenges</button>
        ) : finishing ? (
          <span className="muted">Explain step</span>
        ) : (
          <>
            <button className="primary" data-tour="run" onClick={onRun} disabled={running || !engineUp || timeUp || timeUsed}>
              {running ? "Running…" : "Run tests"}
            </button>
            <button data-tour="finish" onClick={onFinish} disabled={running || !engineUp || timeUp}>
              Finish
            </button>
          </>
        )}
        {account && <AccountMenu account={account} mayLeave={mayLeave} short />}
      </div>
    </header>
  );
}
