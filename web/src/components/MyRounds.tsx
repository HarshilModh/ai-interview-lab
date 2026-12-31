import { useEffect, useRef, useState } from "react";
import { api, ApiError, type RoundEntry } from "../api";
import type { ThemeName } from "../theme/tokens";
import { AccountMenu, type Account } from "./AccountMenu";
import { AskDialog } from "./AskDialog";
import { ArrowIcon, TrashIcon } from "./Icons";
import { Wordmark } from "./Logo";
import { reportHash, ROUNDS_HASH } from "./replayModel";
import { ThemeToggle } from "./ThemeToggle";

const STATE: Record<RoundEntry["state"], string> = { open: "In progress", explaining: "Waiting for your explanations", finished: "Finished", abandoned: "Abandoned" };

/** "Dec 30, 6:43 PM", with the year when it is another one. */
export function startedText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  return new Intl.DateTimeFormat("en", {
    month: "short", day: "numeric", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit",
  }).format(at);
}

function Outcome({ round }: { round: RoundEntry }) {
  const { state, score } = round;
  if (state !== "finished") {
    return <span className={`round-state ${state}`}>{state === "open" && <span className="dot ok" aria-hidden="true" />}{STATE[state]}</span>;
  }
  if (!score) return <span className="round-state">Finished, not scored</span>;
  return (
    <span className="round-state finished">
      <span className="score-segs" aria-hidden="true">
        {Array.from({ length: score.total }, (_, i) => <span key={i} className={i < score.passed ? "on" : ""} />)}
      </span>
      <span className="sr-only">Finished, </span>
      <span><span className="num">{score.passed}</span> of <span className="num">{score.total}</span> {score.unit === "stages" ? "stages" : "fixed"}</span>
    </span>
  );
}

export function RoundRow({ round, onDelete }: { round: RoundEntry; onDelete: () => void }) {
  const inside = (
    <>
      <span className="round-what">
        <strong>{round.title}</strong>
        <span className="round-about">
          {[round.stackName, round.template].filter(Boolean).map((t) => <span key={t}>{t}</span>)}
          {!round.opens && <span>No longer offered</span>}
        </span>
      </span>
      <time dateTime={round.startedAt}>{startedText(round.startedAt)}</time>
      <Outcome round={round} />
      <span className="round-go" aria-hidden="true">{round.opens && <ArrowIcon width={14} height={14} />}</span>
    </>
  );
  return (
    <li>
      {round.opens ? <a className="round-row" href={reportHash(round.id)}>{inside}</a> : <div className="round-row" tabIndex={-1}>{inside}</div>}
      <button type="button" className="round-delete" aria-label={`Delete ${round.title}, ${startedText(round.startedAt)}`} title="Delete" onClick={onDelete}><TrashIcon /></button>
    </li>
  );
}

/** An open round is ended first, unless its challenge is gone: then there is nothing else to do with it. */
export const mustEndFirst = (r: RoundEntry) => r.opens && (r.state === "open" || r.state === "explaining");

export function DeleteRoundDialog({ round, onDelete, onClose }: { round: RoundEntry; onDelete: () => Promise<void>; onClose: () => void }) {
  if (mustEndFirst(round)) {
    return (
      <AskDialog
        title={round.state === "open" ? "End this round first" : "Finish this round first"} keep="Close" onClose={onClose}
        link={<a className="button primary" href={reportHash(round.id)}>Open the round</a>}
      >
        <p>{round.state === "open" ? `${round.title} is still going on. A round can be deleted once it has ended.` : `${round.title} is waiting for your explanations. Write or skip them, and then it can be deleted.`}</p>
      </AskDialog>
    );
  }
  return (
    <AskDialog title="Delete this round?" keep="Keep it" action={{ label: "Delete round", busy: "Deleting…", run: onDelete }} onClose={onClose}>
      <p>{round.title}, started {startedText(round.startedAt)}, is deleted with its files, chat, report and replay. This cannot be undone.</p>
      <p>It still counts as one of the rounds of its day.</p>
    </AskDialog>
  );
}

/** The newest round that can still be played or explained. */
export const roundToContinue = (rounds: RoundEntry[]) => rounds.find((r) => r.opens && (r.state === "open" || r.state === "explaining")) ?? null;

/** On the challenge page: back into the round that is still open. */
export function ContinueRound({ round, onEnd }: { round: RoundEntry; onEnd?: () => void }) {
  return (
    <section className="continue" aria-labelledby="continue-h">
      <span className="dot ok" aria-hidden="true" />
      <p>
        <strong id="continue-h">{round.title}</strong>
        <span>{[round.stackName, round.template, `started ${startedText(round.startedAt)}`].filter(Boolean).join(" · ")}</span>
      </p>
      <a href={ROUNDS_HASH}>All rounds</a>
      {onEnd && round.state === "open" && <button onClick={onEnd}>End round</button>}
      <a className="button primary" href={reportHash(round.id)}>{round.state === "open" ? "Continue" : "Explain your fixes"}</a>
    </section>
  );
}

interface Props {
  account: Account;
  theme: ThemeName;
  onToggleTheme: () => void;
}

/** Hosted mode: every round of the account, newest first. */
export function MyRounds({ account, theme, onToggleTheme }: Props) {
  const [rounds, setRounds] = useState<RoundEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<RoundEntry | null>(null);
  const [deleted, setDeleted] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = async (before?: string) => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.rounds(before);
      setRounds((all) => (before ? [...(all ?? []), ...next.rounds] : next.rounds));
      setMore(next.more);
      return next.rounds.length;
    } catch (e: any) {
      setError(e.message);
      return 0;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => void load(), []);

  const loadOlder = async () => {
    const shown = rounds?.length ?? 0;
    // The button goes away after the last part, so the keyboard goes on at the first new round, with or without a link.
    if (await load(rounds?.at(-1)?.id)) requestAnimationFrame(() => (list.current?.children[shown]?.querySelector(".round-row") as HTMLElement | null)?.focus());
  };

  const remove = async (round: RoundEntry) => {
    try {
      await api.deleteRound(round.id);
    } catch (e) {
      // Already deleted, for example in another tab.
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
    const at = rounds!.indexOf(round);
    const left = rounds!.filter((r) => r !== round);
    setAsked(null);
    setRounds(left);
    setDeleted(`${round.title} is deleted.`);
    if (left.length === 0 && more) void load();
    // The keyboard goes on at the round that is now in its place, or the last one.
    requestAnimationFrame(() => ((list.current?.children[Math.min(at, left.length - 1)]?.querySelector(".round-delete") as HTMLElement | null) ?? heading.current)?.focus());
  };

  return (
    <>
      <header className="picker-bar">
        <a href="#" className="home-link" aria-label="Rehearse, back to challenges"><Wordmark size={32} /></a>
        <div className="picker-bar-end">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          <AccountMenu account={account} />
        </div>
      </header>
      <main className="picker rounds">
        <div className="rounds-head">
          <h1 ref={heading} tabIndex={-1}>My rounds</h1>
          {rounds && rounds.length > 0 && <a className="button" href="#">New round</a>}
        </div>
        {rounds === null && !error && (
          <div className="skeleton-card" role="status" aria-label="Loading your rounds">
            <span className="skeleton w60" />
            <span className="skeleton w40" />
          </div>
        )}
        {rounds?.length === 0 && (
          <div className="rounds-empty">
            <h2>No rounds yet</h2>
            <p>Each round you start is listed here, with its report once it is finished.</p>
            <a className="button primary" href="#">Pick a challenge</a>
          </div>
        )}
        {rounds && rounds.length > 0 && <ul className="round-list" ref={list}>{rounds.map((r) => <RoundRow key={r.id} round={r} onDelete={() => setAsked(r)} />)}</ul>}
        <p className="sr-only" role="status">{deleted}</p>
        {error && (
          <div className="error-banner" role="alert">
            {error}
            <button className="small" onClick={() => void (rounds ? loadOlder() : load())}>Try again</button>
          </div>
        )}
        {more && !error && <button className="rounds-more" onClick={() => void loadOlder()} disabled={busy}>{busy ? "Loading…" : "Load older"}</button>}
      </main>
      {asked && <DeleteRoundDialog round={asked} onDelete={() => remove(asked)} onClose={() => setAsked(null)} />}
    </>
  );
}
