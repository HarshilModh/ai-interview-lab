import { useCallback, useEffect, useRef, useState } from "react";
import { api, SIGNED_IN_EVENT, SIGNED_OUT_EVENT, type Me } from "./api";
import { App } from "./App";
import { BlockingNotice } from "./components/BlockingNotice";
import { parseRoute } from "./components/replayModel";
import { signInStep } from "./components/signInModel";
import { SignedInTab, SignInAgain, SignInScreen } from "./components/SignIn";
import { useTheme } from "./theme/theme";

/**
 * Who is at the page. Local mode has no accounts: there this shows the app and does nothing else.
 * In hosted mode the app is shown to a signed-in person only.
 */
export function Root() {
  const look = useTheme();
  const theme = { theme: look.theme, onToggleTheme: look.toggle };
  const [me, setMe] = useState<Me | null>(null);
  const [down, setDown] = useState<string | null>(null);
  /** The sign-in ended while a round is open: the round stays on the page, under the question to sign in. */
  const [ended, setEnded] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [{ step, error }] = useState(() => signInStep(window.location.search));
  const person = me?.mode === "hosted" ? me.user : null;
  const personRef = useRef(person);
  personRef.current = person;
  const focused = useRef<HTMLElement | null>(null);

  // The address is cleaned, so that loading the page again does not repeat an old message.
  useEffect(() => {
    if (step === "failed") window.history.replaceState(null, "", window.location.pathname + window.location.hash);
  }, [step]);

  const ask = useCallback(async () => {
    const now = await api.me();
    setDown(null);
    if (now.mode === "local" || !personRef.current) return setMe(now);
    if (!now.user) return;
    // Somebody else signed in: `key` below gives them a page of their own.
    setMe(now);
    setEnded(false);
  }, []);

  // Until it is known who is here, and while waiting for a sign-in in another tab.
  const waiting = me === null || ended || (me.mode === "hosted" && !me.user);
  useEffect(() => {
    if (!waiting) return;
    const tick = () => ask().catch((e) => setDown(e.message));
    void tick();
    window.addEventListener("focus", tick);
    const t = me === null || ended ? setInterval(tick, 3000) : undefined;
    return () => {
      window.removeEventListener("focus", tick);
      clearInterval(t);
    };
  }, [waiting, me === null, ended, ask]);

  useEffect(() => {
    const out = () => {
      if (!personRef.current) return;
      if (!parseRoute(window.location.hash).attemptId) return setMe({ mode: "hosted", user: null });
      focused.current ??= document.activeElement as HTMLElement | null;
      setEnded(true);
    };
    window.addEventListener(SIGNED_OUT_EVENT, out);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, out);
  }, []);

  // Back again: what failed meanwhile is asked for again, and typing goes on where it stopped.
  const wasEnded = useRef(false);
  useEffect(() => {
    if (wasEnded.current && !ended) {
      window.dispatchEvent(new Event(SIGNED_IN_EVENT));
      focused.current?.focus();
      focused.current = null;
    }
    wasEnded.current = ended;
  }, [ended]);

  const leave = () => {
    // The next person at this browser starts at the beginning.
    window.history.replaceState(null, "", window.location.pathname);
    setMe({ mode: "hosted", user: null });
    setEnded(false);
  };
  const signOut = async () => {
    await api.signOut();
    leave();
  };
  const deleteAccount = async () => {
    await api.deleteAccount();
    // Only the cookies of this browser are left, and they open nothing any more.
    await api.signOut().catch(() => {});
    leave();
    setDeleted(true);
  };

  if (!me) return down ? <BlockingNotice health={null} error={down} /> : null;
  if (me.mode === "local") return <App {...theme} account={null} />;
  if (!person) {
    const tab = step === "again" || step === "again-failed" || step === "done";
    return <SignInScreen {...theme} error={deleted ? null : error} deleted={deleted} tab={tab} go={step === "again"} />;
  }
  if (step === "again" || step === "done") return <SignedInTab {...theme} />;
  return (
    <>
      <div className="page" {...(ended ? { inert: "" } : {})}>
        <App key={person.email} {...theme} account={{ person, onSignOut: signOut, onDelete: deleteAccount }} />
      </div>
      {ended && <SignInAgain />}
    </>
  );
}
