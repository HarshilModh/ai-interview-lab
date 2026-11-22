import { useEffect, useState } from "react";
import { api, type ChallengeInfo } from "../api";
import type { ThemeName } from "../theme/tokens";
import { ArrowIcon } from "./Icons";
import { Wordmark } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

interface Props {
  disabled: boolean;
  theme: ThemeName;
  onToggleTheme: () => void;
  onStart: (id: string) => Promise<void>;
}

export function ChallengePicker({ disabled, theme, onToggleTheme, onStart }: Props) {
  const [challenges, setChallenges] = useState<ChallengeInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  useEffect(() => {
    api.challenges().then(setChallenges, (e) => setError(e.message));
  }, []);

  const start = async (id: string) => {
    setStarting(id);
    setError(null);
    try {
      await onStart(id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStarting(null);
    }
  };

  return (
    <>
    <header className="picker-bar">
      <Wordmark size={24} />
      <ThemeToggle theme={theme} onToggle={onToggleTheme} />
    </header>
    <main className="picker">
      <h1>Pick a challenge</h1>
      <p className="lede">You get a repository with seeded bugs, tickets written as user complaints, and a test suite. Fix what you can; the report shows <mark>how you worked</mark>.</p>
      {error && <div className="error-banner">{error}</div>}
      {challenges === null && !error && (
        <div className="skeleton-card" role="status" aria-label="Loading challenges">
          <span className="skeleton w60" />
          <span className="skeleton w40" />
        </div>
      )}
      {challenges?.length === 0 && <p className="muted">No challenges are installed.</p>}
      <ul className="challenge-list">
        {challenges?.map((c, i) => (
          <li key={c.id} className="challenge-card" style={{ "--i": i } as React.CSSProperties}>
            <div className="challenge-main">
              <h2>{c.title}</h2>
              <ul className="chips" aria-label="Stack">
                {c.stack.split(" + ").map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              <p className="muted">
                {c.mode === "bugfix" ? "Bug-fix round" : c.mode} · {c.bugCount} bugs
              </p>
            </div>
            <button className="primary" disabled={disabled || starting !== null} onClick={() => start(c.id)}>
              {starting === c.id ? "Starting…" : <>Start <ArrowIcon width={13} height={13} /></>}
            </button>
          </li>
        ))}
      </ul>
      <dl className="facts">
        <div>
          <dt>Sandboxed</dt>
          <dd>Your code and terminal run in a container with no network and no access to your files.</dd>
        </div>
        <div>
          <dt>Scored fairly</dt>
          <dd>Tests and their configuration are taken from the original, so editing them changes nothing.</dd>
        </div>
        <div>
          <dt>Feedback from rules</dt>
          <dd>The same session always gets the same report, with the rule behind each score.</dd>
        </div>
      </dl>
    </main>
    </>
  );
}
