import type { Limits, RoundEntry } from "../api";
import { AskDialog } from "./AskDialog";

/** "today at 7:00 PM", in the time zone of the person who reads it. Limits are over within a day. */
export function againText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(at);
  return `${at.toDateString() === now.toDateString() ? "today" : "tomorrow"} at ${time}`;
}

export const roundsLeftText = (n: number) => `${n} ${n === 1 ? "round" : "rounds"} left today`;

export const LIMIT_NOTICE_ID = "limit-notice";

/** Why no round can be started now, in the server's words, and from when on it is possible again. */
export function LimitNotice({ refusal, contact, onPromo, now }: { refusal: NonNullable<Limits["refusal"]>; contact?: string | null; /** Given when a promo code would help. */ onPromo?: () => void; now?: Date }) {
  const [, what, more] = /^(.*?\.)(?:\s+(.*))?$/s.exec(refusal.message) ?? [null, refusal.message, ""];
  const again = refusal.again && `You can start a new round ${againText(refusal.again, now)}.`;
  return (
    <div className="key-notice limit-notice" id={LIMIT_NOTICE_ID} role="status">
      <p>
        <strong>{what}</strong>
        <span>{[again, more].filter(Boolean).join(" ")}</span>
        {refusal.limit === "rounds" && contact && (
          <span>
            Need more? Write to <a href={`mailto:${contact}?subject=${encodeURIComponent("More rounds on Rehearse")}`}>{contact}</a> with your GitHub username.
          </span>
        )}
        {refusal.limit !== "open" && <span>There are no limits when you <a href="/#start">run Rehearse on your own computer</a>.</span>}
      </p>
      {refusal.limit === "rounds" && onPromo && <button type="button" className="small" onClick={onPromo}>Enter a promo code</button>}
    </div>
  );
}

/** Before the last day for new rounds: until when they can be started. */
export function LastDayNotice({ until }: { until: string }) {
  const day = new Intl.DateTimeFormat("en", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(until));
  return (
    <div className="key-notice limit-notice">
      <p>
        <strong>New rounds can be started until {day}.</strong>
        <span>After that, none can start for now. Rounds in progress go on, and your reports and replays stay here.</span>
      </p>
    </div>
  );
}

/** Asks before the open round is ended from the challenge page. */
export function EndRoundDialog({ round, onEnd, onClose }: { round: RoundEntry; onEnd: () => Promise<void>; onClose: () => void }) {
  return (
    <AskDialog title="End this round?" keep="Keep it" action={{ label: "End round", busy: "Ending…", run: onEnd }} onClose={onClose}>
      <p>{round.title} ends now, with no final test run and no explanations. Its report will say that it was abandoned. It still counts as one of today's rounds.</p>
    </AskDialog>
  );
}
