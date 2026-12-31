import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import type { ThemeName } from "../theme/tokens";
import { ExampleRound } from "./ExampleRound";
import { GitHubIcon } from "./Icons";
import { Wordmark } from "./Logo";
import { comeBack, comeBackToTab, SIGN_IN_AGAIN } from "./signInModel";
import { ThemeToggle } from "./ThemeToggle";

/** Going to GitHub is one step with a secret in a cookie: a second one at the same time would break the first. */
let going = false;

async function goToGitHub(back: { callbackURL: string; errorCallbackURL: string }): Promise<void> {
  if (going) return;
  going = true;
  try {
    window.location.assign((await api.signIn(back)).url);
  } finally {
    going = false;
  }
}

interface FrameProps {
  theme: ThemeName;
  onToggleTheme: () => void;
  title: string;
  children: ReactNode;
}

function Frame({ theme, onToggleTheme, title, children }: FrameProps) {
  return (
    <div className="signin-page">
      <div className="signin-side">
        <header className="signin-bar">
          <Wordmark size={32} />
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </header>
        <main className="signin">
          <h1>{title}</h1>
          {children}
        </main>
      </div>
      <ExampleRound />
    </div>
  );
}

/** Hosted mode without a sign-in. The address that was asked for is opened afterwards. */
export function SignInScreen({ theme, onToggleTheme, error: failed, deleted = false, tab = false, go = false }: Omit<FrameProps, "title" | "children"> & {
  /** Why the last try did not work. */
  error: string | null;
  /** The account was deleted a moment ago. */
  deleted?: boolean;
  /** This tab was opened from a round in another one, and is not needed afterwards. */
  tab?: boolean;
  /** Go to GitHub without waiting for the button. */
  go?: boolean;
}) {
  const [busy, setBusy] = useState(go);
  const [error, setError] = useState(failed);
  const signIn = () => {
    setBusy(true);
    setError(null);
    goToGitHub(tab ? comeBackToTab : comeBack(window.location.hash)).catch((e) => {
      setError(e.message);
      setBusy(false);
    });
  };
  useEffect(() => {
    if (go) signIn();
    // Coming back from GitHub with the browser's button shows this page as it was left.
    const shown = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Frame theme={theme} onToggleTheme={onToggleTheme} title={tab ? "Sign in again" : "Sign in and start a round"}>
      <p className="lede">
        {tab ? "Your round stays open in the other tab." : "Fix realistic bugs against the clock, then read how you worked. Your rounds and reports are kept in your account."}
      </p>
      {deleted && !busy && <p className="signin-done" role="status">Your account is deleted, with all its rounds.</p>}
      {error && <p className="signin-error" role="alert">{error}</p>}
      <button className="primary signin-button" onClick={signIn} disabled={busy}>
        <GitHubIcon width={18} height={18} /> {busy ? "Opening GitHub…" : "Continue with GitHub"}
      </button>
      <p className="signin-note">We store your name, your email address and your GitHub ID. We get no access to your repositories.</p>
      <p className="signin-note">By signing in you accept the <a href="/terms">terms</a>. The <a href="/privacy">privacy policy</a> says what is stored, why and for how long.</p>
    </Frame>
  );
}

/** The end of a tab that was opened to sign in again. */
export function SignedInTab({ theme, onToggleTheme }: Omit<FrameProps, "title" | "children">) {
  return (
    <Frame theme={theme} onToggleTheme={onToggleTheme} title="You are signed in">
      <p className="lede">Close this tab and go on in the other one. Your round is there as you left it.</p>
      <p className="signin-note">Closed it already? <a href="/app/#/rounds">Open my rounds</a></p>
    </Frame>
  );
}

/** Over an open round whose sign-in ended. GitHub opens in a new tab, because leaving the page would lose unsaved text. */
export function SignInAgain() {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => link.current?.focus(), []);
  return (
    <div className="blocking" role="dialog" aria-modal="true" aria-labelledby="again-h" aria-describedby="again-p">
      <div className="blocking-card">
        <h2 id="again-h">Sign in to continue</h2>
        <p id="again-p">Your sign-in has ended. This page stays as it is, with the text you have not saved. A running round goes on until its time is up.</p>
        <a ref={link} className="button primary signin-button" href={SIGN_IN_AGAIN} target="_blank" rel="noopener">
          <GitHubIcon width={18} height={18} /> Continue with GitHub
        </a>
        <p className="muted">Opens a new tab. Come back here afterwards.</p>
      </div>
    </div>
  );
}
