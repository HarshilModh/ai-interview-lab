import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RoundEntry } from "../api";
import { wordMatches } from "./AskDialog";
import { AccountMenu, DeleteAccountDialog } from "./AccountMenu";
import { ContinueRound, DeleteRoundDialog, RoundRow, roundToContinue, startedText } from "./MyRounds";
import { parseRoute } from "./replayModel";
import { SignInAgain, SignInScreen } from "./SignIn";
import { comeBack, personInitials, signInStep } from "./signInModel";

/** Hosted mode's screens: signing in, the account menu and "My rounds". */

describe("the address after GitHub", () => {
  it("is the one that was asked for, also after a refusal", () => {
    expect(comeBack("#/attempt/abc12/replay/7")).toEqual({ callbackURL: "/app/#/attempt/abc12/replay/7", errorCallbackURL: "/app/?signin=failed#/attempt/abc12/replay/7" });
    expect(comeBack("")).toEqual({ callbackURL: "/app/", errorCallbackURL: "/app/?signin=failed" });
  });
  it("is told in our words, and never shows what the address says", () => {
    expect(signInStep("")).toEqual({ step: null, error: null });
    expect(signInStep("?signin=again")).toEqual({ step: "again", error: null });
    expect(signInStep("?signin=done&error=access_denied")).toEqual({ step: "done", error: null });
    expect(signInStep("?signin=failed&error=access_denied").error).toContain("did not allow");
    expect(signInStep("?signin=again-failed&error=unable_to_create_user").error).toContain("Confirm it in your GitHub settings");
    expect(signInStep("?signin=failed&error=signup_disabled").error).toContain("New accounts are closed");
    for (const e of ["?signin=failed", "?signin=failed&error=Call+0800+now", "?signin=failed&error=state_mismatch"]) expect(signInStep(e).error).toBe("The sign-in did not work. Try again.");
    for (const e of ["?signin=<b>", "?signin=FAILED", "?error=access_denied"]) expect(signInStep(e)).toEqual({ step: null, error: null });
  });
});

it("a person's initials, whatever their name looks like", () => {
  const of = (name: string) => personInitials(name, "mail@example.com");
  expect(["Ada Lovelace", "ada", "Ada King Lovelace", "Élodie Ñandú", "山田 太郎", "", "  ", "!!"].map(of)).toEqual(["AL", "A", "AL", "ÉÑ", "山太", "M", "M", "?"]);
});

it("the list has an address of its own", () => {
  expect(parseRoute("#/rounds")).toEqual({ attemptId: null, replay: null, rounds: true });
  for (const other of ["#/rounds/x", "#rounds", "#/attempt/rounds/"]) expect(parseRoute(other).rounds).toBeUndefined();
});

describe("a round in the list", () => {
  const round = (more: Partial<RoundEntry>): RoundEntry => ({ id: "abc12", title: "Event Booking", stackName: "Django", template: "Free practice", startedAt: "2026-05-04T10:00:00.000Z", state: "open", score: null, opens: true, ...more });
  const html = (more: Partial<RoundEntry> = {}) => renderToStaticMarkup(createElement(RoundRow, { round: round(more), onDelete: () => {} }));
  const words = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  it("leads to the round, and says how it stands", () => {
    expect(html()).toContain('href="#/attempt/abc12"');
    expect(words(html())).toMatch(/^Event Booking Django Free practice .* In progress$/);
    expect(words(html({ state: "explaining" }))).toContain("Waiting for your explanations");
    expect(words(html({ state: "abandoned" }))).toContain("Abandoned");
    expect(words(html({ state: "finished", score: { passed: 2, total: 3, unit: "bugs" } }))).toContain("Finished, 2 of 3 fixed");
    expect(words(html({ state: "finished", score: { passed: 0, total: 4, unit: "stages" } }))).toContain("Finished, 0 of 4 stages");
    expect(words(html({ state: "finished" }))).toContain("Finished, not scored");
  });
  const asks = (more: Partial<RoundEntry>) => renderToStaticMarkup(createElement(DeleteRoundDialog, { round: round(more), onDelete: async () => {}, onClose: () => {} }));
  it("can be deleted once it has ended, after a question that says what is lost", () => {
    expect(html({ state: "finished" })).toMatch(/<button [^>]*aria-label="Delete Event Booking, May 4/);
    for (const state of ["finished", "abandoned"] as const) {
      expect(words(asks({ state }))).toMatch(/files, chat, report and replay\. This cannot be undone\..*still counts.*Keep it Delete round$/);
    }
    for (const state of ["open", "explaining"] as const) {
      expect(asks({ state })).not.toContain("danger");
      expect(asks({ state })).toContain('href="#/attempt/abc12"');
      expect(words(asks({ state, opens: false })), "nothing else can be done with it").toContain("Delete round");
    }
  });
  it("stays when its challenge is gone, without a link", () => {
    const gone = html({ opens: false, state: "finished", score: { passed: 1, total: 3, unit: "bugs" }, stackName: null, template: null });
    expect(gone).not.toContain("href");
    // The keyboard goes on here when it is the first of the older ones.
    expect(gone).toContain('tabindex="-1"');
    expect(words(gone)).toContain("No longer offered");
    expect(words(gone)).toContain("1 of 3 fixed");
  });
  it("is offered on the challenge page while it can go on: the newest one that opens", () => {
    const [ended, gone, explaining, open] = [round({ state: "abandoned" }), round({ opens: false }), round({ id: "exp01", state: "explaining" }), round({ id: "old01" })];
    expect(roundToContinue([ended, gone, explaining, open])).toBe(explaining);
    expect(roundToContinue([ended, gone])).toBeNull();
    const strip = (r: RoundEntry) => renderToStaticMarkup(createElement(ContinueRound, { round: r }));
    expect(strip(open)).toContain('href="#/attempt/old01">Continue<');
    expect(strip(explaining)).toContain('href="#/attempt/exp01">Explain your fixes<');
    expect(strip(open)).toContain('href="#/rounds"');
  });
  it("names the year only when it is another one", () => {
    const now = new Date(2027, 0, 2);
    expect(startedText(new Date(2027, 0, 1, 9, 5).toISOString(), now)).toMatch(/^Jan 1, 9:05\sAM$/);
    expect(startedText(new Date(2026, 11, 31, 18, 43).toISOString(), now)).toMatch(/^Dec 31, 2026, 6:43\sPM$/);
  });
});

describe("the screens", () => {
  const theme = { theme: "dark" as const, onToggleTheme: () => {} };
  it("sign-in: one way in, what is stored, and why the last try failed", () => {
    const page = renderToStaticMarkup(createElement(SignInScreen, { ...theme, error: "Because." }));
    expect(page.match(/class="primary/g)).toHaveLength(1);
    expect(page).toContain("your name, your email address and your GitHub ID");
    expect(page).toMatch(/role="alert">Because\./);
    expect(renderToStaticMarkup(createElement(SignInScreen, { ...theme, error: null }))).not.toContain("alert");
  });
  it("signing in accepts the terms, and both texts are one click away", () => {
    const page = renderToStaticMarkup(createElement(SignInScreen, { ...theme, error: null }));
    expect(page).toContain('By signing in you accept the <a href="/terms">');
    expect(page).toContain('<a href="/privacy">');
    expect(page).not.toContain("is deleted");
    expect(renderToStaticMarkup(createElement(SignInScreen, { ...theme, error: null, deleted: true }))).toMatch(/role="status">Your account is deleted/);
  });
  it("deleting the account says what is lost, and needs a typed word", () => {
    const asks = renderToStaticMarkup(createElement(DeleteAccountDialog, { person: { name: "Ada", email: "ada@example.com" }, onDelete: async () => {}, onClose: () => {} }));
    for (const t of ["ada@example.com", "all your rounds", "AI keys", "cannot be undone"]) expect(asks).toContain(t);
    expect(asks).toMatch(/<button class="danger" disabled="">Delete account/);
    expect(["delete", " Delete ", "DELETE"].every((t) => wordMatches(t, "delete"))).toBe(true);
    expect(["", "delet", "delete it"].some((t) => wordMatches(t, "delete"))).toBe(false);
  });
  it("signing in again leaves the page with the unsaved text alone", () => {
    const over = renderToStaticMarkup(createElement(SignInAgain));
    expect(over).toMatch(/<a [^>]*href="\/app\/\?signin=again" target="_blank" rel="noopener"/);
  });
  it("the account menu names the account, also where only the initials fit", () => {
    const menu = (name: string) => renderToStaticMarkup(createElement(AccountMenu, { short: true, account: { person: { name, email: "ada@example.com" }, onSignOut: async () => {}, onDelete: async () => {} } }));
    expect(menu("Ada Lovelace")).toContain('aria-label="Account of Ada Lovelace"');
    expect(menu("")).toContain('aria-label="Account of ada@example.com"');
  });
});
