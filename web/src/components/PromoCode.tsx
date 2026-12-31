import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type Limits } from "../api";

interface Props {
  /** The code counted. The dialog stays open to say so. */
  onUsed: (limits: Limits) => void;
  onClose: () => void;
}

/** Hosted mode: enter a promo code, for more rounds a day. */
export function PromoCodeDialog({ onUsed, onClose }: Props) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rounds, setRounds] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    input.current?.focus();
    return () => {
      dialog.current?.close();
      if (before?.isConnected) before.focus();
    };
  }, []);
  useEffect(() => {
    if (rounds !== null) done.current?.focus();
  }, [rounds]);
  const use = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !code.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const limits = await api.usePromoCode(code);
      onUsed(limits);
      setRounds(limits.roundsPerDay);
    } catch (e: any) {
      setError(e.message);
      input.current?.focus();
    }
    setBusy(false);
  };
  return (
    <dialog
      ref={dialog} className="blocking" aria-labelledby="promo-h"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      {rounds === null ? (
        <form className="blocking-card" onSubmit={(e) => void use(e)}>
          <h2 id="promo-h">Enter a promo code</h2>
          <p>With a valid code you can start more rounds each day.</p>
          <label className="ask-word">
            <span>Promo code</span>
            <input
              ref={input} value={code} onChange={(e) => setCode(e.target.value)} readOnly={busy} maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false}
              aria-invalid={error !== null} aria-describedby={error ? "promo-error" : undefined}
            />
          </label>
          {error && <p className="field-error" id="promo-error" role="alert">{error}</p>}
          <div className="row">
            <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="primary" disabled={busy || !code.trim()}>{busy ? "Checking…" : "Use code"}</button>
          </div>
        </form>
      ) : (
        <div className="blocking-card">
          <h2 id="promo-h">Your code works</h2>
          <p role="status">You can now start {rounds} rounds a day, one at a time.</p>
          <div className="row">
            <button ref={done} type="button" className="primary" onClick={onClose}>Done</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
