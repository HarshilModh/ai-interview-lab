/** Signing in to hosted mode: the addresses the page is opened at, and what they mean. */

/**
 * `?signin=` in the address:
 *   failed      GitHub sent the person back without a sign-in
 *   again       a tab opened from a running round, which goes to GitHub by itself
 *   again-failed, done      how that tab comes back
 */
export type SignInStep = "failed" | "again" | "again-failed" | "done";
const STEPS: SignInStep[] = ["failed", "again", "again-failed", "done"];

export function signInStep(search: string): { step: SignInStep | null; error: string | null } {
  const q = new URLSearchParams(search);
  const step = STEPS.find((s) => s === q.get("signin")) ?? null;
  return { step, error: step === "failed" || step === "again-failed" ? failure(q.get("error")) : null };
}

/** Our words for a refused sign-in. What the address says is never shown. */
function failure(code: string | null): string {
  if (code === "access_denied") return "You did not allow the sign-in at GitHub, so nothing was changed.";
  if (code === "signup_disabled") return "New accounts are closed at the moment, so nothing was stored. People who have an account can sign in.";
  if (code === "unable_to_create_user" || code === "account_not_linked" || code === "email_not_verified") {
    return "GitHub has not confirmed your email address, so you were not signed in. Confirm it in your GitHub settings under Emails, then try again.";
  }
  return "The sign-in did not work. Try again.";
}

/** Where GitHub sends the person afterwards. `hash` is the address that was asked for. */
export const comeBack = (hash: string) => ({ callbackURL: `/app/${hash}`, errorCallbackURL: `/app/?signin=failed${hash}` });
export const comeBackToTab = { callbackURL: "/app/?signin=done", errorCallbackURL: "/app/?signin=again-failed" };
/** The link of a page that must not be left. */
export const SIGN_IN_AGAIN = "/app/?signin=again";

/** Up to two letters for a person: their first and last name, or the start of the only one. */
export function personInitials(name: string, email: string): string {
  const words = (name.trim() || email).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const first = (w: string | undefined) => (w ? [...w][0] : "");
  return (words.length > 1 && name.trim() ? first(words[0]) + first(words.at(-1)) : first(words[0]) || "?").toUpperCase();
}
