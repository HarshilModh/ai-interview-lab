import { useEffect, useRef, useState } from "react";
import { api, type AssistantSettings as Settings, type ProviderSettings } from "../api";
import { Disclosure } from "./Disclosure";
import { ProviderIcon } from "./Icons";

interface Props {
  onClose: () => void;
  /** Called after a key was saved or removed, so the picker can check again whether the assistant is usable. */
  onChanged: () => void;
}

/**
 * What the screen says about each provider that the server doesn't send: where to get a
 * key, which .env variable holds it, and who pays. Keyed by the server's provider id.
 */
const FACTS: Record<string, { keyLabel: string; keyPage: string; keyPageName: string; envVar: string; billing: string }> = {
  gemini: {
    keyLabel: "Gemini API key",
    keyPage: "https://aistudio.google.com/apikey",
    keyPageName: "Google AI Studio",
    envVar: "GEMINI_API_KEY",
    billing: "Requests are made with your own key, so they count against your Google AI Studio plan and its limits.",
  },
  claude: {
    keyLabel: "Anthropic API key",
    keyPage: "https://platform.claude.com",
    keyPageName: "the Claude Console",
    envVar: "ANTHROPIC_API_KEY",
    billing: "There is no free tier: every request is billed to your own Anthropic account.",
  },
};

/**
 * THE ASSISTANT'S SETTINGS SCREEN.
 *
 * One section per provider (Google Gemini, Anthropic Claude): whether it can be used and
 * why not, and a form to save or remove that provider's API key. A key goes to the server
 * and nowhere else; the server never sends it back, so this screen can only say that a key
 * is set and where it came from. Each input is emptied as soon as its save succeeds, and
 * saving one provider's key never touches the other's.
 */
export function AssistantSettings({ onClose, onChanged }: Props) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.assistantSettings().then(setSettings, (e) => setError(e.message));
  }, []);

  // Escape closes the dialog, like the other dialogs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** Run a save or remove. Returns whether it worked, so a section can clear its input. */
  const change = async (action: () => Promise<Settings>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      setSettings(await action());
      onChanged();
      return true;
    } catch (e: any) {
      setError(e.message); // the server's messages never repeat the key
      return false;
    } finally {
      setBusy(false);
    }
  };

  const anyUsable = settings?.providers.some((p) => p.usable) ?? false;
  const defaultName = settings?.providers.find((p) => p.id === settings.defaultProvider)?.name;
  const usableCount = settings?.providers.filter((p) => p.usable).length ?? 0;

  return (
    <div className="blocking" role="dialog" aria-modal="true" aria-labelledby="assistant-settings-h" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="blocking-card settings-card">
        <h2 id="assistant-settings-h">Assistant settings</h2>

        {!settings && !error && <span className="skeleton w60" role="status" aria-label="Loading settings" />}

        {settings && (
          <>
            <p className="muted">
              {anyUsable
                ? usableCount > 1
                  ? `Both providers are ready. New attempts use ${defaultName} unless you choose the other one.`
                  : `${defaultName} is ready. Add the other provider's key to choose between them.`
                : "Add a key for at least one provider to use the assistant."}
            </p>
            {settings.providers.map((p) => (
              <ProviderSection
                key={p.id}
                provider={p}
                kept={settings.keysKept}
                busy={busy}
                onSave={(key) => change(() => api.saveProviderKey(p.id, key))}
                onRemove={() => change(() => api.removeProviderKey(p.id))}
              />
            ))}

            <dl className="settings-defaults">
              <div>
                <dt>Messages per attempt</dt>
                <dd>{settings.defaults.messageBudget}</dd>
              </div>
              <div>
                <dt>Token cap per attempt</dt>
                <dd>{settings.defaults.tokenCap.toLocaleString("en")} (approximate)</dd>
              </div>
            </dl>
            <p className="muted small-print">These {settings.keysKept === "account" ? "are the same for everybody" : "come from the .env file"} and apply to attempts you start from now on.</p>
            <Disclosure provider={usableCount === 1 ? defaultName : "the provider you choose"} kept={settings.keysKept} />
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

interface SectionProps {
  provider: ProviderSettings;
  kept: Settings["keysKept"];
  busy: boolean;
  onSave: (key: string) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
}

/** One provider: its status, its key form (or a note when the key comes from the environment) and its models. */
function ProviderSection({ provider, kept, busy, onSave, onRemove }: SectionProps) {
  const facts = FACTS[provider.id];
  const [key, setKey] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const inputId = `${provider.id}-key`;

  const keyText = !provider.keySet
    ? "No key is set."
    : provider.keySource === "environment"
      ? `A key is set in the environment${facts ? ` (${facts.envVar})` : ""}.`
      : kept === "account" ? "A key is saved in your account." : "A key is saved in your settings file.";

  return (
    <section className="settings-provider" aria-labelledby={`${provider.id}-h`}>
      <h3 id={`${provider.id}-h`} className="settings-status">
        <span className={`dot ${provider.usable ? "ok" : "bad"}`} aria-hidden />
        <span className="provider-name"><span className={`provider-mark pm-${provider.id}`} aria-hidden="true"><ProviderIcon id={provider.id} width={16} height={16} /></span>{provider.name}</span>
        <strong className="settings-state">{provider.usable ? "Ready to use" : "Not available"}</strong>
      </h3>
      {!provider.usable && provider.reason && <p className="muted">{provider.reason}</p>}
      <p>{keyText}</p>

      {provider.canChangeKey && facts ? (
        <form
          className="settings-key"
          onSubmit={(e) => {
            e.preventDefault();
            if (key.trim() && !busy) void onSave(key.trim()).then((ok) => ok && setKey(""));
          }}
        >
          <label htmlFor={inputId}>{facts.keyLabel}</label>
          <div className="settings-key-row">
            <input
              id={inputId}
              ref={input}
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder={provider.keySet ? "Paste a new key to replace the saved one" : "Paste your key"}
            />
            <button type="submit" className="primary" disabled={busy || key.trim() === ""}>
              Save
            </button>
            {provider.keySet && (
              <button type="button" onClick={() => void onRemove().then((ok) => ok && input.current?.focus())} disabled={busy}>
                Remove
              </button>
            )}
          </div>
          <p className="muted small-print">
            Get a key from <a href={facts.keyPage} target="_blank" rel="noreferrer noopener">{facts.keyPageName}</a>. {kept === "account" ? "It is stored encrypted in your account" : "It is stored only on this computer, in a file only you can read"}, and is never shown again. {facts.billing}
          </p>
        </form>
      ) : provider.keySource === "environment" ? (
        <p className="info-banner" role="note">
          The key comes from the environment, so it cannot be changed here. Change {facts?.envVar ?? "the variable"} and restart the server to use another one.
        </p>
      ) : null}

      <p className="muted small-print">
        Models: strong <code>{provider.models.strong}</code>, weak <code>{provider.models.weak}</code>.
      </p>
    </section>
  );
}
