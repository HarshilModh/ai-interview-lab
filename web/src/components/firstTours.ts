/**
 * The tours open by themselves once for somebody who is new: the one of the challenge page when they
 * first come in, and the one of the workspace in the round they start after it. Who has played before
 * is never new, so they get neither.
 */
const TOUR_KEY = "rehearse.tour";

/**
 * Whether this tour is due now. Says yes once, and remembers it on this browser at once, so that
 * loading the page again does not open it again. Without storage it is never due: it would open every time.
 */
export function takeTour(tour: "challenges" | "workspace", storage?: Pick<Storage, "getItem" | "setItem">): boolean {
  try {
    const store = storage ?? window.localStorage;
    const next = store.getItem(TOUR_KEY);
    if (next !== (tour === "challenges" ? null : "workspace")) return false;
    store.setItem(TOUR_KEY, tour === "challenges" ? "workspace" : "done");
    return true;
  } catch {
    return false;
  }
}
