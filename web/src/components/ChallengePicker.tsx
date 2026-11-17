import { useEffect, useState } from "react";
import { api, type ChallengeInfo } from "../api";

export function ChallengePicker({ disabled, onStart }: { disabled: boolean; onStart: (id: string) => Promise<void> }) {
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
    <main className="picker">
      <h1>AI Interview Lab</h1>
      <p className="muted">Pick a challenge. You get a repository with seeded bugs, a task, and a test suite.</p>
      {error && <div className="error-banner">{error}</div>}
      {challenges === null && !error && <p className="muted">Loading challenges…</p>}
      {challenges?.length === 0 && <p className="muted">No challenges are installed.</p>}
      <ul className="challenge-list">
        {challenges?.map((c) => (
          <li key={c.id} className="challenge-card">
            <div>
              <h2>{c.title}</h2>
              <p className="muted">
                {c.stack} · {c.mode === "bugfix" ? "Bug-fix round" : c.mode} · {c.bugCount} bugs
              </p>
            </div>
            <button className="primary" disabled={disabled || starting !== null} onClick={() => start(c.id)}>
              {starting === c.id ? "Starting…" : "Start"}
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
