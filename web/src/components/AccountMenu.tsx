import { useEffect, useRef, useState } from "react";
import type { Person } from "../api";
import { AskDialog } from "./AskDialog";
import { ROUNDS_HASH } from "./replayModel";
import { personInitials } from "./signInModel";

export interface Account {
  person: Person;
  onSignOut: () => Promise<void>;
  onDelete: () => Promise<void>;
}

interface Props {
  account: Account;
  /** Asked before the page is left. False keeps it. */
  mayLeave?: () => boolean;
  /** Only the initials, where the bar is full. */
  short?: boolean;
}

export function DeleteAccountDialog({ person, onDelete, onClose }: { person: Person; onDelete: () => Promise<void>; onClose: () => void }) {
  return (
    <AskDialog title="Delete your account?" keep="Keep it" word="delete" action={{ label: "Delete account", busy: "Deleting…", run: onDelete }} onClose={onClose}>
      <p>This deletes the account of {person.email} with everything in it:</p>
      <ul>
        <li>all your rounds, with their files, chats, reports and replays, also a round that is open now</li>
        <li>your saved AI keys, your name, your email address and your GitHub ID</li>
      </ul>
      <p>This cannot be undone. A new account does not give you more rounds today.</p>
    </AskDialog>
  );
}

/** Hosted mode: whose account this is, their rounds, signing out and deleting it. */
export function AccountMenu({ account, mayLeave = () => true, short = false }: Props) {
  const { name, email } = account.person;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const signOut = async () => {
    if (!mayLeave()) return;
    setLeaving(true);
    setError(null);
    try {
      await account.onSignOut();
    } catch (e: any) {
      setError(e.message);
      setLeaving(false);
    }
  };

  const askToDelete = () => {
    // Where the focus returns to afterwards: the menu itself closes.
    button.current?.focus();
    setOpen(false);
    setDeleting(true);
  };

  return (
    <div className="account" ref={root}>
      <button
        ref={button} type="button" className={`account-button${short ? " short" : ""}`} aria-expanded={open} aria-controls="account-panel"
        aria-label={`Account of ${name || email}`} title={name || email} onClick={() => setOpen(!open)}
      >
        <span className="account-mark" aria-hidden="true">{personInitials(name, email)}</span>
        {!short && <span className="account-name">{name || email}</span>}
      </button>
      {open && (
        <div className="account-panel" id="account-panel">
          <p className="account-who">
            {name && <strong>{name}</strong>}
            <span>{email}</span>
          </p>
          <a href={ROUNDS_HASH} onClick={(e) => (mayLeave() ? setOpen(false) : e.preventDefault())}>My rounds</a>
          <button type="button" onClick={() => void signOut()} disabled={leaving}>{leaving ? "Signing out…" : "Sign out"}</button>
          <button type="button" className="account-delete" onClick={askToDelete}>Delete account…</button>
          {error && <p className="field-error" role="alert">{error}</p>}
        </div>
      )}
      {deleting && <DeleteAccountDialog person={account.person} onDelete={account.onDelete} onClose={() => setDeleting(false)} />}
    </div>
  );
}
