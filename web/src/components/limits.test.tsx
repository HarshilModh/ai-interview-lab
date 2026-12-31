import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RoundEntry } from "../api";
import { againText, EndRoundDialog, LastDayNotice, LimitNotice, roundsLeftText } from "./Limits";
import { ContinueRound } from "./MyRounds";

const words = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const at = (day: number, hour: number) => new Date(2027, 0, day, hour);

describe("a limit on the start screen", () => {
  it("says the day and the time in the reader's own time zone", () => {
    expect(againText(at(10, 19).toISOString(), at(10, 9))).toBe("today at 7:00 PM");
    expect(againText(at(11, 1).toISOString(), at(10, 9))).toBe("tomorrow at 1:00 AM");
  });
  it("says what the limit is and when it goes on", () => {
    const notice = (refusal: Parameters<typeof LimitNotice>[0]["refusal"]) => words(renderToStaticMarkup(createElement(LimitNotice, { refusal, now: at(10, 9) })));
    expect(notice({ limit: "rounds", message: "You have started 2 rounds today, which is the most for one day.", again: at(11, 1).toISOString() }))
      .toBe("You have started 2 rounds today, which is the most for one day. You can start a new round tomorrow at 1:00 AM. There are no limits when you run Rehearse on your own computer .");
    expect(notice({ limit: "hours", message: "The free time is used up. Rounds in progress go on.", again: at(10, 19).toISOString() }))
      .toBe("The free time is used up. You can start a new round today at 7:00 PM. Rounds in progress go on. There are no limits when you run Rehearse on your own computer .");
    expect(notice({ limit: "open", message: "You have a round in progress. Finish or end it, then start another one.", again: null }))
      .toBe("You have a round in progress. Finish or end it, then start another one.");
  });
  it("says whom to write to for more rounds, only when it is the limit of a day and there is an address", () => {
    const notice = (limit: "rounds" | "open" | "hours", contact: string | null) =>
      renderToStaticMarkup(createElement(LimitNotice, { refusal: { limit, message: "No.", again: null }, contact }));
    expect(words(notice("rounds", "me@example.com"))).toBe("No. Need more? Write to me@example.com with your GitHub username. There are no limits when you run Rehearse on your own computer .");
    expect(notice("rounds", "me@example.com")).toContain('href="mailto:me@example.com?subject=More%20rounds%20on%20Rehearse"');
    for (const other of [notice("rounds", null), notice("open", "me@example.com"), notice("hours", "me@example.com")]) expect(other).not.toContain("Write to");
  });
  it("offers a promo code only at the limit of a day, and only when one would help", () => {
    const notice = (limit: "rounds" | "open" | "hours" | "ended", onPromo?: () => void) =>
      words(renderToStaticMarkup(createElement(LimitNotice, { refusal: { limit, message: "No.", again: null }, onPromo })));
    expect(notice("rounds", () => {})).toContain("Enter a promo code");
    expect(notice("rounds")).not.toContain("promo");
    for (const limit of ["open", "hours", "ended"] as const) expect(notice(limit, () => {})).not.toContain("promo");
  });
  it("says until when rounds can be started, and that none can after that", () => {
    const last = words(renderToStaticMarkup(createElement(LastDayNotice, { until: at(31, 19).toISOString() })));
    expect(last).toContain("New rounds can be started until January 31 at 7:00 PM.");
    const ended = words(renderToStaticMarkup(createElement(LimitNotice, { refusal: { limit: "ended", message: "No new rounds can start for now. Rounds in progress go on.", again: null } })));
    expect(ended).toBe("No new rounds can start for now. Rounds in progress go on. There are no limits when you run Rehearse on your own computer .");
  });
  it("counts what is left", () => {
    expect([0, 1, 2].map(roundsLeftText)).toEqual(["0 rounds left today", "1 round left today", "2 rounds left today"]);
  });
});

describe("the round that is in the way", () => {
  const round: RoundEntry = { id: "abc12", title: "Event Booking", stackName: "Django", template: "Free practice", startedAt: "2026-05-04T10:00:00.000Z", state: "open", score: null, opens: true };
  const html = (r: RoundEntry) => words(renderToStaticMarkup(createElement(ContinueRound, { round: r, onEnd: () => {} })));
  it("can be continued or ended, and only explained when it is finished", () => {
    expect(html(round)).toMatch(/End round Continue$/);
    expect(html({ ...round, state: "explaining" })).not.toContain("End round");
  });
  it("is ended only after a question that says what is lost", () => {
    const dialog = words(renderToStaticMarkup(createElement(EndRoundDialog, { round, onEnd: async () => {}, onClose: () => {} })));
    expect(dialog).toContain("Event Booking ends now, with no final test run");
    expect(dialog).toContain("It still counts as one of today");
  });
});
