import { useEffect, useState } from "react";
import { api, type AssistantContext, type AssistantSettings, type AssistantStart, type ChallengeInfo, type TemplateInfo, type Tier } from "../api";
import type { ThemeName } from "../theme/tokens";
import { Disclosure } from "./Disclosure";
import { ArrowIcon, ChatIcon, CheckIcon, ClockIcon, CloseIcon, EyeIcon, GaugeIcon, ProviderIcon, SlidersIcon, WarnIcon } from "./Icons";
import { Wordmark } from "./Logo";
import { StackChoice } from "./StackChoice";
import { ThemeToggle } from "./ThemeToggle";
import { defaultTemplate, initials, misfit, neverWrites, stackKind, templateRules, templateSpecs, type TemplateSpec } from "./rounds";
import { chosenVersion, groupProblems, readStack, saveStack } from "./stacks";

interface Props {
  disabled: boolean;
  /** Whether the sandbox engine is ready: null while it is still being checked. */
  ready: boolean | null;
  theme: ThemeName;
  onToggleTheme: () => void;
  /** Start an attempt with the chosen round template and, where the template allows, the assistant choice. */
  onStart: (id: string, templateId: string, assistant?: Partial<AssistantStart>) => Promise<void>;
  /** Changes whenever a key was saved or removed in the settings dialog, so usability is checked again. */
  settingsVersion: number;
  onOpenSettings: () => void;
}

// The two context modes, in the words the candidate sees.
const MODES: { id: AssistantContext; title: string; text: string }[] = [
  { id: "full-repo", title: "Full repository", text: "Reads, searches and lists every file." },
  { id: "current-file", title: "Current file only", text: "Only your open file and selection." },
];

// The two model tiers. The model names come from the server (.env).
const TIERS: { id: Tier; title: string; text: string }[] = [
  { id: "strong", title: "Strong", text: "The more capable model." },
  { id: "weak", title: "Weak", text: "Smaller: quicker, and more often wrong." },
];

// The message budgets offered, plus the configured default if it is not one of them.
// null means no limit.
const BUDGETS = [10, 20, 40];
function budgetChoices(configured: number): (number | null)[] {
  const list = BUDGETS.includes(configured) ? BUDGETS : [...BUDGETS, configured].sort((a, b) => a - b);
  return [...list, null];
}

// One icon per kind of rule, shared by the round cards and the fixed assistant settings.
const SPEC_ICON: Record<TemplateSpec["kind"], (p: React.SVGProps<SVGSVGElement>) => React.ReactElement> = {
  time: ClockIcon,
  context: EyeIcon,
  budget: ChatIcon,
  tier: GaugeIcon,
  assistant: CloseIcon,
  choose: SlidersIcon,
};

/** What the assistant does and does not do, as a short list instead of a paragraph. */
function AssistantCan({ style, mode }: { style: "guide" | "proposes"; mode: TemplateInfo["mode"] }) {
  const can = style === "proposes" ? ["Explains the code", "Proposes changes as snippets"] : ["Explains the code", "Gives hints"];
  const cannot = style === "proposes" ? ["No file edits", "No commands", "No internet"] : [neverWrites(mode).replace("n", "N"), "No file edits", "No commands", "No internet"];
  return (
    <ul className="can-list" aria-label="What the assistant does">
      {can.map((t) => (
        <li key={t} className="yes"><CheckIcon width={12} height={12} />{t}</li>
      ))}
      {cannot.map((t) => (
        <li key={t} className="no"><CloseIcon width={10} height={10} />{t}</li>
      ))}
    </ul>
  );
}

export function ChallengePicker({ disabled, ready, theme, onToggleTheme, onStart, settingsVersion, onOpenSettings }: Props) {
  const [challenges, setChallenges] = useState<ChallengeInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  // The assistant choice. `usable` comes from the server (is there a key?), and is asked again
  // whenever the settings dialog changes the key.
  const [settings, setSettings] = useState<AssistantSettings | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [wantAssistant, setWantAssistant] = useState(false);
  const [context, setContext] = useState<AssistantContext>("full-repo");
  // The model tier and message budget; undefined until chosen, so the server's defaults show first.
  const [tierChoice, setTierChoice] = useState<Tier | undefined>(undefined);
  const [budgetChoice, setBudgetChoice] = useState<number | null | undefined>(undefined);
  // The provider: the candidate's choice if it is still usable, otherwise the server's default.
  // `usableProviders` is what the candidate can pick from; the choice is shown only when there are two.
  const [providerChoice, setProviderChoice] = useState<string | undefined>(undefined);
  const usableProviders = settings?.providers.filter((p) => p.usable) ?? [];
  const provider =
    usableProviders.find((p) => p.id === providerChoice) ??
    usableProviders.find((p) => p.id === settings?.defaultProvider) ??
    usableProviders[0];
  const tier = tierChoice ?? settings?.defaults.tier ?? "strong";
  const budget = budgetChoice === undefined ? (settings?.defaults.messageBudget ?? 20) : budgetChoice;
  const usable = provider !== undefined;

  // The round templates. Their availability depends on the keys too, so they are asked
  // for again whenever the settings dialog changes a key.
  const [templates, setTemplates] = useState<TemplateInfo[] | null>(null);
  const [templateChoice, setTemplateChoice] = useState<string | undefined>(undefined);
  const template = templates?.find((t) => t.id === templateChoice && t.available) ?? (templates ? defaultTemplate(templates) : undefined);
  const locked = template?.assistant.locked ?? false;
  // Free practice: the candidate's switch. A locked template: its own on/off.
  const on = locked ? !!template?.assistant.enabled && usable : wantAssistant && usable; // a removed key switches it off by itself

  useEffect(() => {
    api.challenges().then(setChallenges, (e) => setError(e.message));
  }, []);
  useEffect(() => {
    api.assistantSettings().then(
      (r) => (setSettings(r), setSettingsError(null)),
      (e) => setSettingsError(e.message),
    );
    api.templates().then(setTemplates, (e) => setError(e.message));
  }, [settingsVersion]);

  // Each problem once, in the stack chosen last wherever it has it.
  const problems = challenges && groupProblems(challenges);
  const [stack, setStack] = useState(readStack);
  const chooseStack = (name: string) => {
    setStack(name);
    saveStack(name);
  };

  const start = async (id: string) => {
    if (!template) return;
    setStarting(id);
    setError(null);
    try {
      // A locked template takes only the provider; free practice takes every choice.
      const assistant: Partial<AssistantStart> | undefined = locked
        ? on && provider ? { provider: provider.id } : undefined
        : { enabled: on, context, ...(on && provider ? { provider: provider.id } : {}), tier, messageBudget: budget };
      await onStart(id, template.id, assistant);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStarting(null);
    }
  };

  // The provider choice, shown for any round with an assistant when more than one has a key.
  const providerField = on && settings && provider && (
    <div className="assist-field">
      <span className="assist-label-text" id="assist-provider-h">Provider</span>
      {usableProviders.length > 1 ? (
        <div className="assist-modes" role="radiogroup" aria-labelledby="assist-provider-h">
          {usableProviders.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={provider.id === p.id} className="mode" onClick={() => setProviderChoice(p.id)}>
              <strong className="provider-name"><span className={`provider-mark pm-${p.id}`} aria-hidden="true"><ProviderIcon id={p.id} width={16} height={16} /></span>{p.name}</strong>
              <span>{p.id === settings.defaultProvider ? "The default for new attempts." : "Billed to your own account with this provider."}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="assist-one-provider">
          <strong className="provider-name"><span className={`provider-mark pm-${provider.id}`} aria-hidden="true"><ProviderIcon id={provider.id} width={16} height={16} /></span>{provider.name}</strong> <span className="muted">is the only provider with a key.</span>
        </p>
      )}
      <span className="small-print">
        {usableProviders.length > 1
          ? `Where the attempt starts. You can switch provider${locked ? "" : ", and model,"} for each prompt in the chat. Every request is billed to your own account with the provider that answers it.`
          : "Every request is billed to your own account with the provider."}
      </span>
    </div>
  );

  return (
    <>
    <header className="picker-bar">
      <Wordmark size={32} />
      <div className="picker-bar-end">
        <span className={`sandbox-pill${ready ? " ok" : ready === false ? " bad" : ""}`} role="status">
          <span className="sandbox-dot" aria-hidden="true" />
          {ready === null ? "Checking the sandbox…" : ready ? "Sandbox ready" : "Sandbox not ready"}
        </span>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      </div>
    </header>
    <main className="picker">
      <section className="picker-hero">
        <h1>Pick a challenge</h1>
        <p className="lede">You get a repository, a test suite, and either seeded bugs to fix or a feature to build in stages. Your report shows <mark>how you worked</mark>.</p>
      </section>
      {error && <div className="error-banner">{error}</div>}
      <div className="picker-grid">
      <div className="picker-main">
      <div className="picker-section-head">
        <h2 className="picker-section-label">Challenges{challenges ? <span className="count">{problems?.length}</span> : null}</h2>
        <p className="picker-section-note">Your score is the number of tickets or stages whose tests pass.</p>
      </div>
      {challenges === null && !error && (
        <div className="skeleton-card" role="status" aria-label="Loading challenges">
          <span className="skeleton w60" />
          <span className="skeleton w40" />
        </div>
      )}
      {challenges?.length === 0 && <p className="muted">No challenges are installed.</p>}
      <ul className="challenge-list">
        {problems?.map((p, i) => {
          const c = chosenVersion(p, stack);
          const unfit = template ? misfit(template, c.mode) : null;
          return (
          <li key={p.id} className="challenge-card" style={{ "--i": i } as React.CSSProperties}>
            <span className="challenge-mark" aria-hidden="true">{initials(c.title)}</span>
            <div className="challenge-main">
              <h2>{c.title}</h2>
              {c.summary && <p className="challenge-summary">{c.summary}</p>}
              {p.versions.length > 1 && <StackChoice problem={p} chosen={c.stackName ?? c.stack} onChoose={chooseStack} />}
              <div className="challenge-meta">
                <ul className="chips" aria-label="Stack">
                  {c.stack.split(" + ").map((t) => (
                    <li key={t} className={`stk stk-${stackKind(t)}`}>{t}</li>
                  ))}
                </ul>
                {c.mode === "staged" ? (
                <span className="bug-pool">
                  <span className="bug-segs" aria-hidden="true">
                    {Array.from({ length: c.stageCount }, (_, k) => <i key={k} className={k === 0 ? "on" : undefined} />)}
                  </span>
                  <span>
                    <span className="num">{c.stageCount}</span> stages<span className="muted">, unlocked one at a time</span>
                  </span>
                </span>
                ) : (
                // The bugs each attempt seeds, out of the pool they are drawn from.
                <span className="bug-pool">
                  <span className="bug-segs" aria-hidden="true">
                    {Array.from({ length: Math.max(c.poolSize, c.bugCount) }, (_, k) => <i key={k} className={k < c.bugCount ? "on" : undefined} />)}
                  </span>
                  <span>
                    <span className="num">{c.bugCount}</span> bugs
                    {c.poolSize > c.bugCount ? <span className="muted">, drawn from <span className="num">{c.poolSize}</span></span> : null}
                  </span>
                </span>
                )}
              </div>
              {unfit && <p id={`unfit-${c.id}`} className="challenge-unfit">{unfit}</p>}
            </div>
            <button
              className="primary"
              disabled={disabled || starting !== null || !template || unfit !== null}
              aria-describedby={unfit ? `unfit-${c.id}` : undefined}
              aria-label={p.versions.length > 1 && starting !== c.id ? `Start ${c.title} in ${c.stackName}` : undefined}
              onClick={() => start(c.id)}
            >
              {starting === c.id ? "Starting…" : <>Start <ArrowIcon width={13} height={13} /></>}
            </button>
          </li>
          );
        })}
      </ul>
      </div>
      <div className="picker-side">
      <h2 className="picker-section-label">Round</h2>
      <section className="round-pick" aria-labelledby="round-pick-h">
        <h2 id="round-pick-h" className="sr-only">Round format</h2>
        {templates === null && !error && (
          <div className="skeleton-card" role="status" aria-label="Loading rounds">
            <span className="skeleton w60" />
            <span className="skeleton w40" />
          </div>
        )}
        <div className="tpl-list" role="radiogroup" aria-labelledby="round-pick-h">
          {templates?.map((t) => {
            const rules = templateRules(t, settings?.defaults.messageBudget ?? null);
            const specs = templateSpecs(t, settings?.defaults.messageBudget ?? null);
            const playable = t.mode === "any" || !!challenges?.some((c) => c.mode === t.mode);
            const needsKey = !t.available && playable && t.assistant.enabled && t.assistant.locked && !usable;
            const selected = template?.id === t.id;
            return (
              <div key={t.id} className={`tpl-card${t.available ? "" : " unavailable"}`}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-disabled={!t.available}
                  disabled={!t.available}
                  className="tpl-choice"
                  onClick={() => setTemplateChoice(t.id)}
                >
                  <span className="tpl-radio" aria-hidden="true" />
                  <span className="tpl-body">
                    <span className="tpl-name">
                      {t.name}
                      {t.mayBeWrong && (
                        <span className="tpl-flag">
                          <WarnIcon width={11} height={11} /> May be wrong
                        </span>
                      )}
                    </span>
                    {/* At a glance for the eye; the same rules in full words for screen readers. */}
                    <span className="tpl-specs" aria-hidden="true">
                      {specs.map((sp) => {
                        const Icon = SPEC_ICON[sp.kind];
                        return (
                          <span key={sp.kind} className="tpl-spec">
                            <Icon width={12} height={12} />
                            {sp.num && <span className="num">{sp.num}</span>}
                            {sp.text}
                          </span>
                        );
                      })}
                    </span>
                    <span className="sr-only">
                      {rules.join(". ")}.{t.assistant.enabled || !t.assistant.locked ? ` ${t.mayBeWrongText}` : ""}
                    </span>
                    {selected && <span className="tpl-summary">{t.summary}</span>}
                  </span>
                </button>
                {!t.available && (
                  <p className="tpl-why">
                    <span>{t.unavailableReason}</span>
                    {needsKey && (
                      <button className="small" onClick={onOpenSettings}>
                        <SlidersIcon width={12} height={12} /> Set up a key
                      </button>
                    )}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
      {template && (template.assistant.enabled || !locked) && (
      <section className="assist-pick" aria-labelledby="assist-pick-h">
        {locked ? (
          <>
            <div className="assist-pick-head">
              <div>
                <h2 id="assist-pick-h">AI assistant</h2>
              </div>
              <span className="tpl-fixed">Fixed for this round</span>
            </div>
            <AssistantCan style={template.assistant.style} mode={template.mode} />
            <dl className="tpl-locked" aria-label="Assistant settings for this round">
              <div>
                <dt><EyeIcon width={12} height={12} /> What it can see</dt>
                <dd>{template.assistant.context === "current-file" ? "Current file only" : "Full repository"}</dd>
              </div>
              <div>
                <dt><GaugeIcon width={12} height={12} /> Model</dt>
                <dd>
                  {template.assistant.tier === "weak" ? "Weak" : "Strong"}
                  {provider && template.assistant.tier && <code>{provider.models[template.assistant.tier]}</code>}
                </dd>
              </div>
              <div>
                <dt><ChatIcon width={12} height={12} /> Messages</dt>
                <dd>{template.assistant.messageBudget === null ? "No limit" : template.assistant.messageBudget === "default" ? (settings?.defaults.messageBudget ?? "default") : template.assistant.messageBudget}</dd>
              </div>
            </dl>
            <p className={`tpl-wrong${template.mayBeWrong ? " fallible" : ""}`} role="note">{template.mayBeWrongText}</p>
            {settings && !usable && (
              <p className="assist-why">
                <span>{settings.providers.map((p) => p.reason).filter(Boolean).join(" ") || "The assistant is not available."}</span>
                <button className="small" onClick={onOpenSettings}>
                  <SlidersIcon width={12} height={12} /> Set up a key
                </button>
              </p>
            )}
            {settingsError && <p className="field-error">Could not check the assistant: {settingsError}</p>}
            {providerField}
            {on && <Disclosure provider={usableProviders.map((p) => p.name)} />}
          </>
        ) : (
          <>
        <div className="assist-pick-head">
          <div>
            <h2 id="assist-pick-h">AI assistant</h2>
            <p className="muted">Optional in this round.</p>
          </div>
          <label className="switch" title={usable ? undefined : "Set up an API key to turn the assistant on"}>
            <input type="checkbox" role="switch" checked={on} disabled={!usable} onChange={(e) => setWantAssistant(e.target.checked)} aria-label="Use the AI assistant in this attempt" />
            <span className="switch-track" aria-hidden="true" />
          </label>
        </div>
        <AssistantCan style="guide" mode={template.mode} />
        {settings && !usable && (
          <p className="assist-why">
            <span>{settings.providers.map((p) => p.reason).filter(Boolean).join(" ") || "The assistant is not available."}</span>
            <button className="small" onClick={onOpenSettings}>
              <SlidersIcon width={12} height={12} /> Set up a key
            </button>
          </p>
        )}
        {settingsError && <p className="field-error">Could not check the assistant: {settingsError}</p>}
        {on && settings && provider && (
          <>
            {providerField}
            <div className="assist-field">
              <span className="assist-label-text" id="assist-context-h">What it can see</span>
              <div className="assist-modes" role="radiogroup" aria-labelledby="assist-context-h">
                {MODES.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={context === m.id} className="mode" onClick={() => setContext(m.id)}>
                    <strong>{m.title}</strong>
                    <span>{m.text}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="assist-field">
              <span className="assist-label-text" id="assist-model-h">Model</span>
              <div className="assist-modes" role="radiogroup" aria-labelledby="assist-model-h">
                {TIERS.map((t) => (
                  <button key={t.id} type="button" role="radio" aria-checked={tier === t.id} className="mode" onClick={() => setTierChoice(t.id)}>
                    <strong>
                      {t.title} <code>{provider.models[t.id]}</code>
                    </strong>
                    <span>{t.text}</span>
                  </button>
                ))}
              </div>
              <span className="small-print">You can switch model during the attempt; the report lists which model gave each reply.</span>
            </div>
            <div className="assist-field">
              <span className="assist-label-text" id="assist-budget-h">Messages</span>
              <div className="segmented" role="radiogroup" aria-labelledby="assist-budget-h">
                {budgetChoices(settings.defaults.messageBudget).map((b) => (
                  <button key={b ?? "none"} type="button" role="radio" aria-checked={budget === b} onClick={() => setBudgetChoice(b)}>
                    {b === null ? "No limit" : b}
                  </button>
                ))}
              </div>
              <span className="small-print">Each prompt that gets a reply uses one. Fixed for the attempt.</span>
            </div>
            <p className={`tpl-wrong${template.mayBeWrong ? " fallible" : ""}`} role="note">{template.mayBeWrongText}</p>
            <Disclosure provider={usableProviders.map((p) => p.name)} />
          </>
        )}
          </>
        )}
        <div className="assist-pick-foot">
          <button className="small" onClick={onOpenSettings}>
            <SlidersIcon width={12} height={12} /> Assistant settings
          </button>
        </div>
      </section>
      )}
      </div>
      </div>

      <section className="round" aria-labelledby="round-h">
        <div className="round-head">
          <h2 id="round-h">How a round works</h2>
          <p className="muted">Everything a real round has, and nothing that gives it away.</p>
        </div>
        <ol className="steps">
          <li>
            <div className="step-visual sv-tickets" aria-hidden="true">
              {["T1", "T2", "T3"].map((t, k) => (
                <span key={t} className="sv-ticket" style={{ "--w": `${[78, 62, 70][k]}%` } as React.CSSProperties}>
                  <b>{t}</b><i />
                </span>
              ))}
            </div>
            <span className="step-n">01</span>
            <h3>Read the tickets</h3>
            <p>Each ticket is a symptom, written like a bug report from a user. None names a file or a line. In a staged round you get one stage to build at a time instead.</p>
          </li>
          <li>
            <div className="step-visual sv-term" aria-hidden="true">
              <code><span className="sv-prompt">$</span> npm test</code>
              <span className="sv-row bad"><CloseIcon width={11} height={11} /><i style={{ width: "64%" }} /></span>
              <span className="sv-row ok"><CheckIcon width={11} height={11} /><i style={{ width: "48%" }} /></span>
              <span className="sv-row ok"><CheckIcon width={11} height={11} /><i style={{ width: "56%" }} /></span>
            </div>
            <span className="step-n">02</span>
            <h3>Reproduce in a sandbox</h3>
            <p>A shell in the attempt's own container: start the service, call it, run one test file. No network.</p>
          </li>
          <li>
            <div className="step-visual sv-code" aria-hidden="true">
              <span><i className="kw" style={{ width: "18%" }} /><i className="fn" style={{ width: "34%" }} /></span>
              <span className="del"><i className="kw" style={{ width: "12%" }} /><i style={{ width: "40%" }} /></span>
              <span className="add"><i className="kw" style={{ width: "12%" }} /><i className="str" style={{ width: "46%" }} /></span>
              <span><i style={{ width: "26%" }} /><i className="fn" style={{ width: "22%" }} /></span>
            </div>
            <span className="step-n">03</span>
            <h3>Fix and run the tests</h3>
            <p>Change the code, then run the suite. Tests and their config always come from the original.</p>
          </li>
          <li>
            <div className="step-visual sv-report" aria-hidden="true">
              {([["Reproduce", 4], ["Breakdown", 3], ["Testing", 4], ["Quality", 4], ["Time", 2]] as const).map(([n, v]) => (
                <span key={n} className="sv-area">
                  <span>{n}</span>
                  <span className="sv-bars">{[1, 2, 3, 4].map((k) => <i key={k} className={k <= v ? "on" : ""} />)}</span>
                </span>
              ))}
            </div>
            <span className="step-n">04</span>
            <h3>Finish for a report</h3>
            <p>Five areas, each scored 1 to 4 by a published rule, with the measurements beside it.</p>
          </li>
        </ol>
      </section>
      <dl className="facts">
        <div>
          <dt>Sandboxed</dt>
          <dd>Your code and terminal run in a container with no network and no access to your files.</dd>
        </div>
        <div>
          <dt>Scored fairly</dt>
          <dd>Tests and their configuration are taken from the original, so editing them changes nothing.</dd>
        </div>
        <div>
          <dt>Feedback from rules</dt>
          <dd>The same session always gets the same report, with the rule behind each score.</dd>
        </div>
      </dl>
    </main>
    </>
  );
}
