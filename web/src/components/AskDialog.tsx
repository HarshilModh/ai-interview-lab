import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

interface Props {
  title: string;
  children: ReactNode;
  /** The harmless answer, which has the focus when nothing has to be typed. */
  keep: string;
  /** What cannot be undone. Without it there is only something to read. */
  action?: { label: string; busy: string; run: () => Promise<void> };
  /** A word to type before the action can be chosen. */
  word?: string;
  /** Another way on, beside the harmless answer. */
  link?: ReactNode;
  onClose: () => void;
}

/** What was typed counts in any case, because a phone may begin it with a capital letter. */
export const wordMatches = (typed: string, word: string) => typed.trim().toLowerCase() === word.toLowerCase();

/**
 * A question before something that cannot be undone. The browser's own dialog keeps the keyboard
 * inside it and closes it with Escape; afterwards the focus is where it was.
 */
export function AskDialog({ title, children, keep, action, word, link, onClose }: Props) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLInputElement & HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    first.current?.focus();
    return () => {
      dialog.current?.close();
      if (before?.isConnected) before.focus();
    };
  }, []);
  const mayRun = !busy && (!word || wordMatches(typed, word));
  const run = async (e: FormEvent) => {
    e.preventDefault();
    if (!action || !mayRun) return;
    setBusy(true);
    setError(null);
    try {
      await action.run();
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog} className="blocking" aria-labelledby={`${id}h`} aria-describedby={`${id}p`}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form className="blocking-card" onSubmit={(e) => void run(e)}>
        <h2 id={`${id}h`}>{title}</h2>
        <div id={`${id}p`}>{children}</div>
        {word && (
          <label className="ask-word">
            <span>Type <strong>{word}</strong> to confirm</span>
            <input ref={first} value={typed} onChange={(e) => setTyped(e.target.value)} disabled={busy} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </label>
        )}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="row">
          <button ref={word ? undefined : first} type="button" onClick={onClose} disabled={busy}>{keep}</button>
          {link}
          {action && <button className="danger" disabled={!mayRun}>{busy ? action.busy : action.label}</button>}
        </div>
      </form>
    </dialog>
  );
}
