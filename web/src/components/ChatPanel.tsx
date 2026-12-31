import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  api,
  ApiError,
  PROMPT_CHARS,
  type AssistantView,
  type Tier,
  type ToolActivity,
  type TurnEvent,
  type TurnRequest,
} from "../api";
import {
  endTurn, errorOpensSettings, failTurn, fromServer, joinQueued, layoutTurn, modelChoices, newLiveTurn, providerLabel, startingChoice, toolSummary, turnNote, windowFor, type Shown, type Steer,
} from "./chatModel";
import { ChatIcon, ChevronIcon, CheckIcon, CloseIcon, FileIcon, InfoIcon, ListIcon, MinusIcon, PlusIcon, SearchIcon, SendIcon, SlidersIcon, StopIcon } from "./Icons";
import { ReplyText } from "./ReplyText";
import { mayBeWrongNote } from "./rounds";

type On = Extract<AssistantView, { enabled: true }>;

interface Props {
  attemptId: string;
  /** False once the attempt is finishing or ended: the history stays, sending stops. */
  active: boolean;
  assistant: On;
  /** The file open in the editor (null when none is open). */
  openPath: string | null;
  /** How many lines of it are selected (0 for no selection). */
  selectionLines: number;
  /** Whether a test run exists whose output could be attached. */
  hasTestOutput: boolean;
  /** What current-file mode sends: the editor's text and selection, read when a prompt is sent. */
  getContext: () => { content: string; selection: string } | null;
  /** The server's fresh view of the assistant (after loading the conversation, after each turn). */
  onView: (v: AssistantView) => void;
  /** What a turn just changed, for the counter in the top bar right away. */
  onUsage: (u: { messagesLeft: number | null; tokensUsed?: number }) => void;
  onOpenSettings: () => void;
  /** Shown as a tab of the side panel: no header or hide button of its own. */
  embedded?: boolean;
  /** Told when a reply starts or stops streaming (for the tab's dot). */
  onStreamingChange?: (streaming: boolean) => void;
}

// What the model's tools are called on screen.
const TOOL_LABEL: Record<string, string> = { read_file: "Read", search: "Searched", list_files: "Listed" };
const TOOL_ICON: Record<string, typeof FileIcon> = { read_file: FileIcon, search: SearchIcon, list_files: ListIcon };

/** The server's reasons a steering message was not added, in plain words. */
function missedWhy(reason: string | null): string {
  switch (reason) {
    case "finished":
    case "stop-condition":
      return "The reply was already finishing, so it could not be added.";
    case "aborted":
      return "The reply was stopped before it could be added.";
    default:
      return "It could not be added to the reply.";
  }
}

/**
 * THE ASSISTANT'S CHAT.
 *
 * It owns the conversation on screen and talks to the server through api.ts:
 *
 *   load        GET  .../assistant/conversation       the saved chat (a reload brings it back)
 *   send        POST .../assistant/turns              a prompt; the reply streams back as events
 *   steer       POST .../assistant/turns/current/steer   add a message to the reply that is streaming
 *   stop        POST .../assistant/turns/current/stop    end the reply that is streaming
 *
 * While a reply streams the input stays enabled. Enter STEERS the reply (the model gets the
 * message after its current step and carries on with it). The Queue button instead keeps ONE
 * prompt to be sent as a new turn when the reply ends. A steer that arrives too late is
 * "not delivered": it never reached the model, so it moves to the queue instead of being lost.
 */
export function ChatPanel({ attemptId, active, assistant, openPath, selectionLines, hasTestOutput, getContext, onView, onUsage, onOpenSettings, embedded = false, onStreamingChange }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [turns, setTurns] = useState<Shown[]>([]);
  // The provider and tier the next prompt uses. Start at the attempt's own; after a reload,
  // those of the last reply (so a switch the candidate made is kept).
  const [choice, setChoice] = useState<{ provider: string; tier: Tier }>({ provider: assistant.provider, tier: assistant.tier });
  const { provider, tier } = choice;
  // How full the model's context window is: the input tokens of the last reply's last call,
  // and which provider produced them (each provider's window has its own size).
  const [contextTokens, setContextTokens] = useState<number | null>(null);
  const [contextProvider, setContextProvider] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [queued, setQueuedState] = useState<string | null>(null);
  const [attachTests, setAttachTests] = useState(false);
  /** A refusal or failure to show in the conversation. The candidate's text stays in the box. */
  const [notice, setNotice] = useState<{ message: string; kind: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // ---- values that callbacks need to read at the moment they run (not at the render that made them) ----
  const cb = useRef({ onView, onUsage });
  cb.current = { onView, onUsage };
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** The queued prompt. The ref is the truth (an event can change it before React re-renders); the state is its mirror. */
  const queuedRef = useRef<string | null>(null);
  const setQueue = (v: string | null) => {
    queuedRef.current = v;
    setQueuedState(v);
  };
  /** The turn streaming right now: its key and how many characters of reply have arrived (where a steer lands). */
  const live = useRef<{ key: string | null; len: number }>({ key: null, len: 0 });
  /** Text of each steering message the server accepted, by id, and outcomes that arrived before the server's answer did. */
  const steerTexts = useRef(new Map<string, string>());
  const earlyOutcomes = useRef(new Map<string, Pick<Steer, "state" | "atChar" | "reason">>());
  const counter = useRef(0);
  const sendRef = useRef<(text: string) => Promise<void>>(async () => {});

  const onStreamingRef = useRef(onStreamingChange);
  onStreamingRef.current = onStreamingChange;
  useEffect(() => onStreamingRef.current?.(streaming), [streaming]);

  // ---- loading the saved conversation ----
  useEffect(() => {
    let stale = false;
    api.conversation(attemptId).then(
      (r) => {
        if (stale) return;
        // Not over a turn the candidate has already started in this tab.
        setTurns((cur) => (cur.length ? cur : r.turns.map(fromServer)));
        const lastReply = [...r.turns].reverse().find((t) => t.reply)?.reply;
        setChoice(startingChoice(r.assistant as Extract<AssistantView, { enabled: true }>, lastReply));
        if (lastReply?.contextTokens != null) {
          setContextTokens(lastReply.contextTokens);
          setContextProvider(lastReply.provider);
        }
        cb.current.onView(r.assistant);
      },
      (e: ApiError) => !stale && setLoadError(e.message),
    );
    return () => {
      stale = true;
    };
  }, [attemptId]);

  /** Ask the server how things stand (messages left, tokens, cap) once a turn is over. */
  const refreshView = () => api.conversation(attemptId).then((r) => cb.current.onView(r.assistant), () => {});

  // ---- keeping the newest text in view, unless the candidate scrolled up to read ----
  const logRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const onScroll = () => {
    const n = logRef.current;
    if (n) pinned.current = n.scrollHeight - n.scrollTop - n.clientHeight < 48;
  };
  useLayoutEffect(() => {
    const n = logRef.current;
    if (n && pinned.current) n.scrollTop = n.scrollHeight;
  }, [turns, notice, collapsed, queued, draft]);

  // ---- the message box grows with the text, up to the limit set in the CSS ----
  const boxRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const n = boxRef.current;
    if (!n) return;
    n.style.height = "";
    // A hidden panel measures 0: leave the CSS height alone then.
    if (draft && n.scrollHeight > n.clientHeight) n.style.height = `${n.scrollHeight}px`;
  }, [draft, collapsed]);

  // ---- changing one turn ----
  const patch = (key: string, fn: (t: Shown) => Shown) => setTurns((all) => all.map((t) => (t.key === key ? fn(t) : t)));

  /** A steering message got its answer: placed in the reply, or too late (then it joins the queue). */
  const settle = (key: string, id: string, outcome: Pick<Steer, "state" | "atChar" | "reason">) => {
    const text = steerTexts.current.get(id);
    if (text === undefined) {
      // The server's event beat its own HTTP answer. Remember it until the answer arrives.
      earlyOutcomes.current.set(id, outcome);
      return;
    }
    patch(key, (t) => ({ ...t, steers: t.steers.map((s) => (s.id === id ? { ...s, ...outcome } : s)) }));
    if (outcome.state === "missed") setQueue(joinQueued(queuedRef.current, text));
  };

  /** One server event for the streaming turn. */
  const handle = (key: string, e: TurnEvent) => {
    switch (e.type) {
      case "text":
        live.current.len += e.delta.length;
        patch(key, (t) => ({ ...t, reply: t.reply + e.delta }));
        return;
      case "tool":
        patch(key, (t) => ({ ...t, tools: [...t.tools, { tool: e.kind, target: e.target, ok: e.ok }] }));
        return;
      case "steer":
        // A delivered steer lands at the point in the reply that has arrived so far.
        settle(key, e.id, e.delivered ? { state: "delivered", atChar: live.current.len, reason: null } : { state: "missed", atChar: null, reason: e.reason });
        return;
      case "done":
        patch(key, (t) => endTurn(t, e));
        if (e.contextTokens !== null) {
          setContextTokens(e.contextTokens);
          setContextProvider(provider);
        }
        cb.current.onUsage({ messagesLeft: e.messagesLeft, tokensUsed: e.tokensUsed });
        return;
      case "error":
        patch(key, (t) => failTurn(t, e));
        cb.current.onUsage({ messagesLeft: e.messagesLeft });
        return;
    }
  };

  /** Put text back where the candidate can see it: the box if it is empty, otherwise the queue. */
  const restore = (text: string) => {
    if (draftRef.current.trim()) setQueue(joinQueued(queuedRef.current, text));
    else setDraft(text);
  };

  // ---- sending a prompt ----
  const send = async (text: string) => {
    const key = `live${++counter.current}`;
    const body: TurnRequest = { text, tier, provider };
    if (attachTests) body.attachTestOutput = true;
    if (openPath) {
      if (assistant.context === "current-file") {
        // Current-file mode sends the editor's own text (saved or not) and the selection.
        const c = getContext();
        body.file = { path: openPath, content: c?.content ?? "", ...(c?.selection ? { selection: c.selection } : {}) };
      } else {
        body.file = { path: openPath }; // full-repo: only which file is open; the model reads it with its tools
      }
    }
    const hadAttach = attachTests;
    setNotice(null);
    setStreaming(true);
    setStopping(false);
    setAttachTests(false);
    live.current = { key, len: 0 };
    pinned.current = true; // show the new prompt, also when the candidate had scrolled up to read
    steerTexts.current.clear();
    earlyOutcomes.current.clear();
    setTurns((all) => [...all, newLiveTurn(key, text, openPath)]);

    let started = false;
    let clean = true; // false when the turn failed or was stopped: then the queued prompt waits for the candidate
    try {
      await api.turn(attemptId, body, (e) => {
        if (e.type === "start") started = true;
        if (e.type === "error") {
          clean = false;
          restore(text); // the prompt was not answered: give the text back
        }
        if (e.type === "done" && (e.endReason === "stopped" || e.endReason === "restart")) clean = false;
        handle(key, e);
      });
    } catch (e: any) {
      clean = false;
      if (!started) {
        // Refused before anything streamed: the turn leaves the screen, the text stays with the candidate.
        setTurns((all) => all.filter((t) => t.key !== key));
        restore(text);
        if (hadAttach) setAttachTests(true);
        setNotice({ message: e.message, kind: e instanceof ApiError ? String(e.status) : "connection" });
      } else {
        patch(key, (t) => ({ ...t, live: false, error: { message: e.message, kind: "connection" } }));
      }
    }
    live.current = { key: null, len: 0 };
    setStreaming(false);
    setStopping(false);
    void refreshView();
    // A queued prompt goes out when the reply ends normally; after a stop or a failure it waits.
    const next = queuedRef.current;
    if (next && clean) {
      setQueue(null);
      void sendRef.current(next);
    }
  };
  sendRef.current = send;

  // ---- steering, queueing, stopping ----
  const steer = async (text: string) => {
    const key = live.current.key;
    if (!key) return;
    setDraft("");
    setNotice(null);
    try {
      const { id } = await api.steer(attemptId, text);
      steerTexts.current.set(id, text);
      const early = earlyOutcomes.current.get(id);
      earlyOutcomes.current.delete(id);
      const added: Steer = { id, text, state: "pending", atChar: null, reason: null, ...early };
      patch(key, (t) => ({ ...t, steers: [...t.steers, added] }));
      if (added.state === "missed") setQueue(joinQueued(queuedRef.current, text));
    } catch (e: any) {
      restore(text);
      setNotice({ message: e.message, kind: e instanceof ApiError ? String(e.status) : "connection" });
    }
  };

  const stop = async () => {
    setStopping(true);
    try {
      await api.stopTurn(attemptId);
    } catch (e: any) {
      // 409 means the reply had just ended by itself: nothing to stop.
      if (!(e instanceof ApiError && e.status === 409)) setNotice({ message: e.message, kind: "connection" });
      setStopping(false);
    }
  };

  const submit = () => {
    const text = draft.trim();
    if (!text || locked) return;
    if (streaming) void steer(text);
    else {
      setDraft("");
      void send(text);
    }
  };
  const queueDraft = () => {
    const text = draft.trim();
    if (!text || locked || queued !== null) return;
    setQueue(text);
    setDraft("");
  };

  // ---- what the input may do right now ----
  const reason = !active
    ? "The attempt is finished, so the assistant is closed."
    : assistant.capReached
      ? "The token cap for this attempt was reached."
      : assistant.messagesLeft !== null && assistant.messagesLeft <= 0 && !streaming
        ? "No messages left: this attempt's message budget is used up."
        : assistant.turnInProgress && !streaming
          ? "A reply is still being produced. Try again in a moment."
          : null;
  const locked = reason !== null;

  // ---- what the assistant sees with the next prompt, as chips in the message box ----
  const fileOnly = assistant.context === "current-file";
  const selected = selectionLines > 0 ? `${selectionLines} line${selectionLines === 1 ? "" : "s"} selected` : null;
  const contextChips = (
    <div className="ctx" role="group" aria-label="What the assistant sees">
      <span className="ctx-chip ctx-mode" title={fileOnly ? "It sees only the open file and your selection. Fixed for this attempt." : "It can read, search and list every file. Fixed for this attempt."}>
        {fileOnly ? <FileIcon width={12} height={12} /> : <ListIcon width={12} height={12} />}
        {fileOnly ? "Current file only" : "Full repository"}
      </span>
      {openPath ? (
        <span className="ctx-chip" title={fileOnly ? `Sent with your next prompt: ${openPath}${selected ? `, ${selected}` : " (the whole file)"}` : `Open in the editor: ${openPath}`}>
          {!fileOnly && <FileIcon width={12} height={12} />}
          <code>{openPath.split("/").pop()}</code>
          {fileOnly && selected && <span>{selected}</span>}
        </span>
      ) : (
        fileOnly && <span className="ctx-chip off">No file open, only your question is sent</span>
      )}
      <label className={`ctx-chip ctx-toggle${attachTests ? " on" : ""}${hasTestOutput && !locked ? "" : " off"}`} title={hasTestOutput ? "Send the output of your latest test run with the next prompt" : "Run the tests first"}>
        <input type="checkbox" className="sr-only" aria-label="Attach test output" checked={attachTests} disabled={!hasTestOutput || locked} onChange={(e) => setAttachTests(e.target.checked)} />
        {attachTests ? <CheckIcon width={12} height={12} /> : <PlusIcon width={12} height={12} />}
        Test output
      </label>
    </div>
  );

  if (collapsed && !embedded) {
    return (
      <aside className="chat collapsed" aria-label="Assistant">
        <button className="small" onClick={() => setCollapsed(false)} aria-label="Show assistant">
          <ChevronIcon width={12} height={12} style={{ transform: "rotate(180deg)" }} /> Assistant
          {streaming && <span className="dot ok live-dot" aria-label="a reply is streaming" />}
        </button>
      </aside>
    );
  }

  // A round that fixes the tier offers only that tier, on each usable provider.
  const choices = modelChoices(assistant).filter((c) => !assistant.tierLocked || c.tier === assistant.tier);
  /** Which model answers the next prompt: a menu, or plain text when the round fixes it. */
  const modelPicker = assistant.tierLocked && Object.keys(assistant.providers).length < 2 ? (
      <span className="chat-model fixed" title="This round fixes the model tier.">
        {assistant.tier === "strong" ? "Strong" : "Weak"} · {choices[0]?.model}
      </span>
    ) : (
    <label className="chat-model">
      <span className="sr-only">{assistant.tierLocked ? "Provider for the next prompt" : "Model for the next prompt"}</span>
      <select
        value={`${provider}|${tier}`}
        disabled={!active}
        onChange={(e) => {
          const [p, t] = e.target.value.split("|");
          setChoice({ provider: p, tier: t as Tier });
        }}
      >
        {/* One group per provider when the attempt can use more than one; a flat list otherwise. */}
        {Object.keys(assistant.providers).length > 1
          ? Object.keys(assistant.providers).map((p) => (
              <optgroup key={p} label={providerLabel(p)}>
                {choices.filter((c) => c.provider === p).map((c) => (
                  <option key={c.tier} value={`${p}|${c.tier}`}>
                    {c.tier === "strong" ? "Strong" : "Weak"} · {c.model}
                  </option>
                ))}
              </optgroup>
            ))
          : choices.map((c) => (
              <option key={c.tier} value={`${c.provider}|${c.tier}`}>
                {c.tier === "strong" ? "Strong" : "Weak"} · {c.model}
              </option>
            ))}
      </select>
      <ChevronIcon width={10} height={10} />
    </label>
    );
  const wrongNote = (
    <p className={`chat-wrong${assistant.mayBeWrong ? " fallible" : ""}`} role="note">
      <InfoIcon width={12} height={12} /> {mayBeWrongNote(assistant.mayBeWrong)}
    </p>
  );
  const windowSize = windowFor(assistant, contextProvider ?? assistant.provider);
  const last = turns[turns.length - 1];
  const statusText = streaming ? "The assistant is replying." : last && !last.live && last.endReason ? "The reply has finished." : "";

  return (
    <aside className={embedded ? "chat chat-embedded" : "chat"} aria-label="Assistant">
      {!embedded && (
      <div className="panel-head chat-head">
        <span className="chat-title">
          <ChatIcon width={13} height={13} /> Assistant
        </span>
        <button className="small" onClick={() => setCollapsed(true)} aria-label="Hide assistant">
          Hide <ChevronIcon width={12} height={12} />
        </button>
      </div>
      )}
      {/* A round where the assistant may be wrong keeps the warning in view. */}
      {assistant.mayBeWrong && wrongNote}

      <div className="chat-log" ref={logRef} onScroll={onScroll} role="log" aria-label="Conversation" aria-live="off" tabIndex={0}>
        {!assistant.mayBeWrong && wrongNote}
        {turns.length === 0 && !loadError && (
          <div className="chat-empty">
            <span className="chat-empty-mark" aria-hidden="true">
              <ChatIcon width={18} height={18} />
            </span>
            <p>
              Ask about the code. {assistant.context === "current-file" ? "It sees only the file you have open." : "It can read, search and list the files in this repository."}{" "}
              {assistant.style === "proposes"
                ? "It explains the code and may propose a change as a short snippet; applying it is up to you."
                : "It guides you with explanations and hints, and leaves the code to you."}
            </p>
          </div>
        )}
        {loadError && (
          <div className="chat-error" role="alert">
            Could not load the conversation: {loadError}
          </div>
        )}
        {turns.map((t) => (
          <TurnView key={t.key} turn={t} onOpenSettings={onOpenSettings} />
        ))}
        {notice && (
          <div className="chat-error" role="alert">
            <span>{notice.message}</span>
            <button className="small icon" aria-label="Dismiss" onClick={() => setNotice(null)}>
              <CloseIcon />
            </button>
          </div>
        )}
      </div>
      <p className="sr-only" role="status">
        {statusText}
      </p>

      <div className="chat-composer">
        {queued !== null && (
          <div className="queued" aria-label="Queued prompt">
            <span className="queued-label">Queued</span>
            <span className="queued-text" title={queued}>
              {queued}
            </span>
            <span className="queued-actions">
              {!streaming && (
                <button className="small" disabled={locked} onClick={() => { const q = queued; setQueue(null); void send(q); }}>
                  Send
                </button>
              )}
              <button className="small" disabled={draft.trim() !== ""} title={draft.trim() ? "Clear the box first" : "Move it back to the box to edit"} onClick={() => { setDraft(queued); setQueue(null); }}>
                Edit
              </button>
              <button className="small icon" aria-label="Cancel the queued prompt" onClick={() => setQueue(null)}>
                <CloseIcon />
              </button>
            </span>
          </div>
        )}
        {/* One box holds what will be sent, the input, the model and the buttons, like the composer in Cursor. */}
        <div className="composer-box">
        {contextChips}
        <textarea
          ref={boxRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape" && streaming && !stopping) {
              e.preventDefault();
              void stop();
            }
          }}
          rows={2}
          maxLength={PROMPT_CHARS}
          disabled={locked}
          aria-label={streaming ? "Message to steer the reply" : "Ask the assistant"}
          placeholder={locked ? "" : streaming ? "Add a message to steer the reply…" : "Ask about the code…"}
        />
        <div className="chat-toolbar">
          {modelPicker}
          <div className="chat-actions">
            {streaming ? (
              <>
                <button onClick={() => void stop()} disabled={stopping} aria-label="Stop the reply" title="Stop the reply (Esc)">
                  <StopIcon width={13} height={13} /> Stop
                </button>
                <button onClick={queueDraft} disabled={!draft.trim() || queued !== null} title={queued !== null ? "One prompt can be queued: cancel or edit it first" : "Send this as a new prompt when the reply ends"}>
                  Queue
                </button>
                <button className="primary" onClick={submit} disabled={!draft.trim()} title="Add this message to the reply (Enter)">
                  <SendIcon width={13} height={13} /> Steer
                </button>
              </>
            ) : (
              <button className="primary" onClick={submit} disabled={locked || !draft.trim()} title="Send (Enter). Shift+Enter starts a new line.">
                <SendIcon width={13} height={13} /> Send
              </button>
            )}
          </div>
        </div>
        </div>
        {reason && (
          <p className="chat-note" role="note">
            <MinusIcon width={12} height={12} /> {reason}
          </p>
        )}
        <div className="chat-usage">
          <Meter label="Tokens" used={assistant.tokensUsed} total={assistant.tokenCap} hint="Tokens this attempt has used, against its cap." />
          {windowSize !== null && (
            <Meter
              label="Context"
              used={contextTokens ?? 0}
              total={windowSize}
              hint={contextTokens === null ? "How full the model's context window is. Known after the first reply." : "How full the model's context window was on the last reply's final request."}
            />
          )}
        </div>
      </div>
    </aside>
  );
}

/** One prompt with what the assistant did and said, in reading order. Also used by the replay. */
export function TurnView({ turn: t, onOpenSettings, awaiting = false }: {
  turn: Shown;
  onOpenSettings: () => void;
  /** The replay, at a step before the reply arrived: the prompt and its steers, no reply block. */
  awaiting?: boolean;
}) {
  const parts = layoutTurn(t);
  const open = (i: number) => t.live && i === parts.length - 1; // only the last stretch is still growing
  const waiting = t.live && t.reply.trim() === "";
  const unplaced = t.steers.filter((s) => awaiting || s.state !== "delivered");
  return (
    <article className="turn">
      <div className="msg msg-user">
        <span className="msg-label">You</span>
        <p className="msg-text">{t.text}</p>
      </div>

      {awaiting && <Looked tools={t.tools} working={false} />}

      {!awaiting && <div className="msg msg-reply">
        <span className="msg-label">Assistant</span>
        <Looked tools={t.tools} working={waiting} />
        {waiting && (
          <span className="typing" role="img" aria-label="The assistant is working">
            <i /><i /><i />
          </span>
        )}
        {parts.map((p, i) =>
          p.kind === "reply" ? (
            <ReplyText key={i} text={p.text} open={open(i)} />
          ) : (
            <div key={i} className="msg msg-steer">
              <span className="msg-label">You, steering</span>
              <p className="msg-text">{p.steer.text}</p>
            </div>
          ),
        )}
      </div>}

      {unplaced.map((s) => (
        <div key={s.id} className={`msg msg-steer ${s.state}`}>
          <span className="msg-label">{s.state === "delivered" ? "You, steering" : s.state === "pending" ? "You, steering…" : "You, not delivered"}</span>
          <p className="msg-text">{s.text}</p>
          {s.state === "missed" && <p className="steer-why">{missedWhy(s.reason)} It is in your queue.</p>}
        </div>
      ))}

      {turnNote(t) && <p className="turn-note">{turnNote(t)}</p>}
      {t.error && (
        <div className="chat-error" role="alert">
          <span>{t.error.message}</span>
          {errorOpensSettings(t.error.kind) && (
            <button className="small" onClick={onOpenSettings}>
              <SlidersIcon width={12} height={12} /> Assistant settings
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/** One thing the assistant looked at: "Read src/app.ts". */
function Step({ step: c, short = false }: { step: ToolActivity; /** Only the file's name, for the one-line form. */ short?: boolean }) {
  const Icon = TOOL_ICON[c.tool] ?? FileIcon;
  const everything = c.tool === "list_files" && /^(\*\*(\/\*)?|\.|\/)?$/.test(c.target);
  return (
    <>
      <Icon width={13} height={13} />
      <span className="tool-what">{TOOL_LABEL[c.tool] ?? c.tool}{everything && " all files"}</span>
      {!everything && <code title={c.target}>{short && c.tool === "read_file" ? c.target.split("/").pop() : c.target}</code>}
      {!c.ok && <span className="badge bad">refused</span>}
    </>
  );
}

/**
 * What the assistant looked at, in one line above its reply. While it works the line names
 * the latest step; afterwards it sums them up. Open it to see every step.
 */
function Looked({ tools, working }: { tools: ToolActivity[]; working: boolean }) {
  if (tools.length === 0) return null;
  const latest = tools[tools.length - 1];
  if (tools.length === 1) return <p className="looked"><Step step={latest} short /></p>;
  return (
    <details className="looked-all">
      <summary className="looked">
        {working ? <Step step={latest} short /> : <><ListIcon width={13} height={13} /><span className="tool-what">{toolSummary(tools)}</span></>}
        <ChevronIcon className="looked-more" width={11} height={11} />
      </summary>
      <ul className="tools" aria-label="What the assistant looked at">
        {tools.map((c, i) => <li key={i} className={c.ok ? "" : "refused"}><Step step={c} /></li>)}
      </ul>
    </details>
  );
}

/** Tokens as a short number: 950, 12.3k, 1.05M. */
function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
}

/** A small "used of total" line with a short bar (tokens against the cap, or the context window). */
function Meter({ label, used, total, hint }: { label: string; used: number; total: number; hint: string }) {
  const share = total > 0 ? Math.min(1, used / total) : 0;
  return (
    <span className={`meter${share >= 0.9 ? " high" : ""}`} title={hint}>
      <span className="meter-label">{label}</span>
      <span className="meter-bar" aria-hidden="true">
        <span style={{ width: `${share * 100}%` }} />
      </span>
      <span className="meter-value" aria-label={`${label}: ${used.toLocaleString("en")} of ${total.toLocaleString("en")} tokens`}>
        {compact(used)} / {compact(total)}
      </span>
    </span>
  );
}
