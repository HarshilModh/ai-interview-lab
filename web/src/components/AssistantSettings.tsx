import { useEffect, useRef, useState } from "react";
import { api, type AssistantSettings as Settings } from "../api";
import { Disclosure } from "./Disclosure";

interface Props {
  onClose: () => void;
  /** Called after a key was saved or removed, so the picker can check again whether the assistant is usable. */
  onChanged: () => void;
}

const KEY_PAGE = "https://aistudio.google.com/apikey";

/**
 * THE ASSISTANT'S SETTINGS SCREEN.
 *
 * Shows whether the assistant can be used and why not, and lets the candidate save or
 * remove a Gemini API key. The key goes to the server and nowhere else; the server never
 * sends it back, so this screen can only say that a key is set and where it came from.
 * The input is emptied as soon as a save succeeds.
 */
export function AssistantSettings({ onClose, onChanged }: Props) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.assistantSettings().then(setSettings, (e) => setError(e.message));
  }, []);

  // Escape closes the dialog, like the other dialogs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const change = async (action: () => Promise<Settings>, afterOk?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      setSettings(await action());
      afterOk?.();
      onChanged();
    } catch (e: any) {
      setError(e.message); // the server's messages never repeat the key
    } finally {
      setBusy(false);
    }
  };

  const save = () => change(() => api.saveGeminiKey(key.trim()), () => setKey(""));
  const remove = () => change(() => api.removeGeminiKey(), () => input.current?.focus());

  const keyText = !settings
    ? ""
    : !settings.keySet
      ? "No key is set."
      : settings.keySource === "environment"
        ? "A key is set in the environment (GEMINI_API_KEY)."
        : "A key is saved in your settings file.";

  return (
    <div className="blocking" role="dialog" aria-modal="true" aria-labelledby="assistant-settings-h" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="blocking-card settings-card">
        <h2 id="assistant-settings-h">Assistant settings</h2>

        {!settings && !error && <span className="skeleton w60" role="status" aria-label="Loading settings" />}

        {settings && (
          <>
            <p className="settings-status">
              <span className={`dot ${settings.usable ? "ok" : "bad"}`} aria-hidden />
              <strong>{settings.usable ? "Ready to use" : "Not available"}</strong>
              <span className="muted"> · Google Gemini</span>
            </p>
            {!settings.usable && settings.reason && <p className="muted">{settings.reason}</p>}
            <p>{keyText}</p>

            {settings.canChangeKey ? (
              <form
                className="settings-key"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (key.trim() && !busy) void save();
                }}
              >
                <label htmlFor="gemini-key">Gemini API key</label>
                <div className="settings-key-row">
                  <input
                    id="gemini-key"
                    ref={input}
                    type="password"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={settings.keySet ? "Paste a new key to replace the saved one" : "Paste your key"}
                  />
                  <button type="submit" className="primary" disabled={busy || key.trim() === ""}>
                    Save
                  </button>
                  {settings.keySet && (
                    <button type="button" onClick={() => void remove()} disabled={busy}>
                      Remove
                    </button>
                  )}
                </div>
                <p className="muted small-print">
                  Get a free key from <a href={KEY_PAGE} target="_blank" rel="noreferrer noopener">Google AI Studio</a>. It is stored only on this computer, in a file only you can read, and is never shown again.
                </p>
              </form>
            ) : (
              <p className="info-banner" role="note">
                The key comes from the environment, so it cannot be changed here. Change GEMINI_API_KEY and restart the server to use another one.
              </p>
            )}

            <dl className="settings-defaults">
              <div>
                <dt>Messages per attempt</dt>
                <dd>{settings.defaults.messageBudget}</dd>
              </div>
              <div>
                <dt>Token cap per attempt</dt>
                <dd>{settings.defaults.tokenCap.toLocaleString("en")} (approximate)</dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd>
                  <code>{settings.defaults.models[settings.defaults.tier]}</code> ({settings.defaults.tier} tier)
                </dd>
              </div>
            </dl>
            <p className="muted small-print">These come from the .env file and apply to attempts you start from now on.</p>
            <Disclosure />
          </>
        )}

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
