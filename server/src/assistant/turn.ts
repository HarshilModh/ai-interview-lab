import { experimental_createSteering, isStepCount, streamText, ToolChoiceViolationError, type Experimental_SteeringOutcome as SteeringOutcome } from "ai";
import { baselineDir, requireActive, workspaceDir, type Deps } from "../attempts.js";
import { loadChallenge } from "../challenges.js";
import { ASSISTANT_LIMITS as L, type Tier } from "../config.js";
import { HttpError } from "../errors.js";
import { RUNTIMES } from "../runtimes.js";
import { pullFiles } from "../sandbox/sync.js";
import type { AssistantContext, AttemptRecord } from "../store/Store.js";
import { budgetUsedUp, claimTurn, messagesLeft, modelFor, parseTier, providerOf, recordedProvider, releaseTurn, tokensUsed, usageOf } from "./attemptSettings.js";
import { extractCodeBlocks } from "./codeBlocks.js";
import { assistantFor, type ProviderId } from "./AIProvider.js";
import { drawFlaw, parseTrailer, textFiles, trackability, TrailerFilter, type FlawKind } from "./fallible.js";
import {
  buildMessages, buildUserMessage, historyFromEvents, LAST_STEP_NOTE, latestTestOutput, systemPrompt, type OpenFile,
} from "./prompt.js";
import { classifyProviderError, logProviderError, type ClassifiedError } from "./providerErrors.js";
import { createTools, guard } from "./tools.js";

/**
 * ONE ASSISTANT TURN: THE CANDIDATE ASKS, THE MODEL ANSWERS.
 *
 * Called by POST /api/attempts/:id/assistant/turns. In order:
 *
 *   1. CHECKS      Is the attempt active, the assistant on and usable, are there
 *                  messages and tokens left, is no other turn running, is the input
 *                  sane? Any "no" is a normal JSON error; nothing has been streamed.
 *   2. LOG PROMPT  Write a `prompt` event (what was asked, what was attached).
 *   3. MESSAGES    System prompt + earlier exchanges + the new prompt (prompt.ts).
 *   4. STREAM      Ask the model through the AI SDK. It may call our tools (full-repo
 *                  mode only), up to 8 steps. Text and tool activity are passed to
 *                  the browser as they happen.
 *   5. LIMITS      Two kinds. Between steps, the SDK checks our stop conditions (8
 *                  steps, or the token cap reached) before calling the model again.
 *                  At any moment, one "stop" switch (an AbortController) is flipped by
 *                  the per-call timeout, the per-turn timeout or the browser going
 *                  away. Either way the reason becomes the turn's end reason.
 *   6. FINISH      Charge one message if any reply text came out, add up tokens,
 *                  write the `steer` and `reply` events, send `done` (or `error`).
 *
 * In a FALLIBLE round (a template with a fallible rate) step 3 also draws: a drawn
 * prompt gets the flaw directive in its system prompt, its stream goes through the
 * TrailerFilter (so the hidden trailer never reaches the browser, the log text or the
 * next turn's history), and step 6 writes a `planted-flaw` event before the reply event
 * when the trailer can be read. See fallible.ts.
 *
 * WHILE THE REPLY STREAMS, two more routes can reach the running turn (see `running`):
 *
 *   STEER   POST .../assistant/turns/current/steer  { text }
 *           steerTurn() hands the text to the AI SDK's steering object. The SDK adds it
 *           as a user message at the next step boundary (after the current model call
 *           and its tool calls) and the model carries on with it, even if it was about
 *           to finish. A steer that can't be added before the turn ends is "not
 *           delivered": it never reaches the model and costs nothing.
 *   STOP    POST .../assistant/turns/current/stop
 *           stopTurn() flips the stop switch with the reason "stopped".
 */

/** Why a turn ended. Stored on the reply event and shown to the candidate as a note. */
export type EndReason = "complete" | "step-limit" | "token-cap" | "timeout" | "client-gone" | "stopped" | "provider-error" | "declined" | "time-up" | "restart";

/** What the browser receives, as server-sent events named by `type`. */
export type TurnEvent =
  | { type: "start"; promptSeq: number }
  | { type: "text"; delta: string }
  | { type: "tool"; id: string; kind: string; target: string; ok: boolean }
  // A steering message's outcome. Delivered ones arrive at the point in the reply where
  // they were added; the others arrive just before `done`, with the SDK's reason.
  | { type: "steer"; id: string; delivered: true; step: number }
  | { type: "steer"; id: string; delivered: false; reason: string }
  | {
      type: "done";
      replySeq: number | null;
      endReason: EndReason;
      note: string | null;
      usage: { inputTokens: number; outputTokens: number };
      charged: boolean;
      messagesLeft: number | null; // null: this attempt has no message limit
      tokensUsed: number;
      // The input tokens of the reply's last model call: how much of the context window
      // the conversation now fills. Null when no model call finished.
      contextTokens: number | null;
    }
  | { type: "error"; replySeq: number | null; message: string; kind: string; charged: false; messagesLeft: number | null };

/** One tool call as recorded in the reply event: what was asked for and whether it worked. Never its content. */
interface ToolCallRecord {
  tool: string;
  target: string;
  ok: boolean;
  error?: string; // our own refusal text, e.g. "that path is not part of the repository"
}

// ======================================================================
// 1. CHECKING THE REQUEST
// ======================================================================

/** The request body after checking. */
interface TurnInput {
  text: string;
  file?: OpenFile;
  attachTestOutput: boolean;
  /** The model tier the candidate picked for this prompt; the attempt's starting tier when absent. */
  tier?: Tier;
  /** The provider the candidate picked for this prompt; the attempt's starting provider when absent. */
  provider?: ProviderId;
}

// Cut text to the read limit, saying whether anything was dropped.
const cap = (s: string) => ({ text: s.slice(0, L.readChars), cut: s.length > L.readChars });

/**
 * Check what the browser sent: `{ text, file?: { path, content, selection? }, attachTestOutput? }`.
 * The open file's path goes through the same guard as the tools, so current-file mode
 * can't be used to send the model a file from outside the workspace by name.
 * Its content is the editor's buffer: the candidate's own (possibly unsaved) text.
 */
function parseTurnBody(body: unknown, root: string, context: AssistantContext): TurnInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const text = promptText(b.text);
  if (b.attachTestOutput !== undefined && typeof b.attachTestOutput !== "boolean") {
    throw new HttpError(400, "attachTestOutput must be true or false");
  }
  let file: OpenFile | undefined;
  if (b.file !== undefined && b.file !== null) {
    const f = b.file as Record<string, unknown>;
    const checked = guard(root, f.path);
    if ("error" in checked) throw new HttpError(400, "the open file is not part of the repository");
    if (context === "current-file") {
      // In this mode the file's text IS the context, so it must be there.
      if (typeof f.content !== "string") throw new HttpError(400, "file.content must be text");
      if (f.selection !== undefined && typeof f.selection !== "string") throw new HttpError(400, "file.selection must be text");
      const content = cap(f.content);
      const selection = typeof f.selection === "string" && f.selection.trim() ? cap(f.selection).text : undefined;
      file = { path: checked.rel, content: content.text, truncated: content.cut, selection };
    } else {
      // Full-repo mode only mentions which file is open; the model can read it with its tools.
      file = { path: checked.rel, content: "" };
    }
  }
  if (b.provider !== undefined && (typeof b.provider !== "string" || b.provider === "")) {
    throw new HttpError(400, "provider must be the name of a provider");
  }
  return {
    text,
    file,
    attachTestOutput: b.attachTestOutput === true,
    tier: parseTier(b.tier, "tier"),
    ...(b.provider !== undefined ? { provider: b.provider as ProviderId } : {}),
  };
}

/** A prompt or steering message's text: required, not blank, not too long. */
function promptText(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") throw new HttpError(400, "the prompt is empty");
  if (value.length > L.promptChars) {
    throw new HttpError(400, `the prompt is too long (at most ${L.promptChars.toLocaleString("en")} characters)`);
  }
  return value;
}

// How a tool call is shown: the path for read_file, the pattern (and folder) otherwise.
function describeTarget(tool: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const target =
    tool === "read_file" ? str(i.path)
    : tool === "search" ? str(i.pattern) + (str(i.path) ? ` in ${str(i.path)}` : "")
    : str(i.pattern);
  return target.slice(0, 300); // a model could send something enormous; the log doesn't need it
}

// A tool result is a refusal when it is `{ error: "..." }` (tools never throw; see tools.ts).
const refusalOf = (output: unknown): string | undefined =>
  output && typeof output === "object" && typeof (output as { error?: unknown }).error === "string"
    ? (output as { error: string }).error
    : undefined;

// ======================================================================
// STEERING AND STOP: REACHING A TURN WHILE IT RUNS
// ======================================================================

/** What the steer and stop routes can do to the turn that is running for an attempt. */
interface RunningTurn {
  /** Hand a steering message to the SDK. Returns its id at once; the outcome comes later. */
  steer(text: string): string;
  /** End the reply now, with the end reason "stopped" (or "time-up" when the round ran out). */
  stop(reason?: EndReason): void;
  /** Steering messages accepted so far in this turn (each may cost a message). */
  steersAccepted(): number;
  /** Tokens this turn has used so far (added up after each finished step). */
  tokensSoFar(): number;
}

// The turn whose reply is streaming, per attempt. Kept in memory like the one-turn lock:
// after a restart no turn can be running. Set while the stream is read, removed right after.
const running = new Map<string, RunningTurn>();

/**
 * POST .../assistant/turns/current/steer: add `{ text }` to the running reply.
 * Refused when no reply is streaming (the browser then sends it as a new prompt), or
 * when it could take the attempt past its budget or token cap.
 */
export function steerTurn(rec: AttemptRecord, body: unknown): { id: string } {
  requireActive(rec);
  const s = rec.assistant;
  if (!s?.enabled) throw new HttpError(409, "the assistant is off for this attempt");
  const text = promptText((body as { text?: unknown } | undefined)?.text);
  const turn = running.get(rec.id);
  if (!turn) throw new HttpError(409, "no reply is in progress; send it as a new prompt");
  // The record's usage is updated when the turn ends, so count what this turn may still
  // charge: one message for the prompt, plus one for each steer already accepted.
  const left = messagesLeft(rec); // null: no limit
  if (left !== null && left < turn.steersAccepted() + 2) {
    throw new HttpError(409, "no messages left: this attempt's message budget is used up");
  }
  if (tokensUsed(rec) + turn.tokensSoFar() >= s.tokenCap) throw new HttpError(409, "the token cap for this attempt was reached");
  return { id: turn.steer(text) };
}

/** POST .../assistant/turns/current/stop: end the running reply, keeping what was produced. */
export function stopTurn(rec: AttemptRecord): void {
  const turn = running.get(rec.id);
  if (!turn) throw new HttpError(409, "no reply is in progress");
  turn.stop();
}

/** The round's time ran out: end the running reply, if any, with the end reason "time-up". */
export function stopTurnForTimeUp(attemptId: string): void {
  running.get(attemptId)?.stop("time-up");
}

/** The round is being deleted: end the running reply, if any. */
export function dropTurn(attemptId: string): void {
  running.get(attemptId)?.stop();
}

/** A steer's outcome, simplified: delivered (at which step), or not (and why). */
type SteerResult = { delivered: true; step: number } | { delivered: false; reason: string };

/**
 * Wait for the SDK to settle a steer. It settles every one when the run ends, so this
 * returns at once in practice. The 2-second fallback only guards against a change in this
 * experimental SDK API leaving one unsettled, which would keep the turn (and the chat) locked.
 */
function settle(outcome: Promise<SteeringOutcome>): Promise<SteerResult> {
  let timer: NodeJS.Timeout | undefined;
  const fallback = new Promise<SteerResult>((resolve) => {
    timer = setTimeout(() => resolve({ delivered: false, reason: "finished" }), 2000);
  });
  const real = outcome.then((o): SteerResult =>
    o.type === "delivered" ? { delivered: true, step: o.stepNumber } : { delivered: false, reason: o.reason },
  );
  return Promise.race([real, fallback]).finally(() => clearTimeout(timer));
}

// ======================================================================
// THE TURN
// ======================================================================

/**
 * Run one turn. `emit` sends an event to the browser; `clientGone` fires when the
 * browser disconnects. Throws HttpError (before anything is emitted) when a check fails.
 */
export async function runTurn(
  deps: Deps,
  rec: AttemptRecord,
  body: unknown,
  emit: (e: TurnEvent) => void,
  clientGone: AbortSignal,
): Promise<void> {
  // ---------------- 1. CHECKS (each a JSON error; nothing sent to the model) ----------------
  requireActive(rec); // "finishing" (the explain step) and "ended" attempts are refused here
  const s = rec.assistant;
  if (!s?.enabled) throw new HttpError(409, "the assistant is off for this attempt");
  if (budgetUsedUp(rec)) throw new HttpError(409, "no messages left: this attempt's message budget is used up");
  if (tokensUsed(rec) >= s.tokenCap) throw new HttpError(409, "the token cap for this attempt was reached");
  const root = workspaceDir(deps.store, rec.id);
  const input = parseTurnBody(body, root, s.context);
  // The provider: the one this prompt names, or the one the attempt started with (whatever
  // the configured default is now). It must be one the attempt recorded at its start.
  const providerId = input.provider ?? providerOf(s);
  if (!recordedProvider(s, providerId)) {
    throw new HttpError(400, `this attempt did not record the provider "${providerId}" when it started`);
  }
  // The model: the tier picked for this prompt (or the starting one), using the model name
  // recorded for that provider and tier when the attempt started, so .env edits never change it.
  const tier = input.tier ?? s.tier;
  // A round template can fix the tier: another one is refused before anything is charged.
  if (s.tierLocked && tier !== s.tier) {
    throw new HttpError(400, `this round fixes the ${s.tier} model tier; it cannot be switched`);
  }
  const recordedModel = modelFor(s, tier, providerId);
  if (!recordedModel) throw new HttpError(400, `this attempt did not record a ${tier} model for ${providerId}`);
  // Claimed right after the checks, with no `await` in between, so two prompts sent at
  // the same moment can't both get through.
  if (!claimTurn(rec.id)) throw new HttpError(409, "the assistant is already answering; wait for the reply to finish");

  try {
    // With the keys of the round's owner. After the claim, because in hosted mode this waits for the database.
    const assistant = await assistantFor(deps, rec.owner);
    const provider = assistant.provider(providerId);
    if (!provider) throw new HttpError(503, `the provider "${providerId}" is no longer available`);
    const status = provider.status();
    if (!status.usable) throw new HttpError(503, status.reason ?? `the provider "${providerId}" is not available`);
    const started = Date.now();
    // The assistant reads the files as they are now. A failure is thrown before the prompt is
    // logged, so it costs no message.
    await pullFiles(deps.sandbox, rec.id);
    requireActive((await deps.store.get(rec.id)) ?? rec); // the round may have ended meanwhile
    const events = await deps.store.readEvents(rec.id);

    // ---------------- 2. LOG THE PROMPT ----------------
    // Test output comes from the server's own copy of the latest run, never from the browser.
    const testOutput = input.attachTestOutput
      ? await latestTestOutput(events, async (n) => (await deps.store.getRun(rec.id, n))?.output ?? null, L.testOutputChars)
      : undefined;
    let promptSeq: number;
    try {
      const ev = await deps.store.appendEvent(rec.id, "prompt", {
        text: input.text,
        context: s.context,
        openFile: input.file?.path ?? null,
        // Only whether things were attached; their contents are not kept in the log.
        selection: Boolean(input.file?.selection),
        testOutput: Boolean(testOutput),
        testRun: testOutput?.run ?? null,
      });
      promptSeq = ev.seq;
    } catch {
      // Without the prompt in the log the conversation can't be rebuilt; don't go on.
      throw new HttpError(500, "could not record the prompt; try again");
    }
    emit({ type: "start", promptSeq }); // from here on, errors arrive as stream events

    // ---------------- 3. MESSAGES ----------------
    // The draw, for a fallible round: from the attempt's seed and this prompt's position
    // (failed prompts keep their position, so a retry gets the next draw), and only while
    // fewer flaws than the cap have been planted. Steering messages never draw.
    const flaw: FlawKind | null = s.fallible
      ? drawFlaw({
          seed: rec.seed ?? 0,
          ordinal: events.filter((e) => e.type === "prompt").length + 1,
          rate: s.fallible.rate,
          cap: s.fallible.maxPlanted,
          planted: events.filter((e) => e.type === "planted-flaw").length,
          kinds: RUNTIMES[loadChallenge(rec.challengeId)?.runtime ?? "node"].flawKinds,
        })
      : null;
    const sys = systemPrompt(s.context, s.style ?? "guide", flaw, !!rec.stages);
    // Only a drawn turn is filtered: on any other turn, marker text (from a file, say) is
    // shown as it is and can never create a flaw.
    const trailerFilter = flaw ? new TrailerFilter() : null;
    const messages = buildMessages(
      historyFromEvents(events),
      buildUserMessage({ text: input.text, context: s.context, file: input.file, testOutput }),
    );

    // ---------------- 5. THE STOP SWITCH (set up before streaming starts) ----------------
    // One AbortController; whoever flips it first decides the end reason.
    const controller = new AbortController();
    const stop = (reason: EndReason) => {
      if (!controller.signal.aborted) controller.abort(reason);
    };
    const callMs = deps.assistantTimeouts?.modelCallMs ?? L.modelCallTimeoutMs;
    const turnMs = deps.assistantTimeouts?.turnMs ?? L.turnTimeoutMs;
    const turnTimer = setTimeout(() => stop("timeout"), turnMs); // the whole turn
    let callTimer = setTimeout(() => stop("timeout"), callMs); // the current model call
    const onGone = () => stop("client-gone");
    if (clientGone.aborted) onGone();
    else clientGone.addEventListener("abort", onGone, { once: true });
    const serverStops = deps.work?.interrupted;
    const onRestart = () => stop("restart");
    if (serverStops?.aborted) onRestart();
    else serverStops?.addEventListener("abort", onRestart, { once: true });

    // ---------------- 4. STREAM ----------------
    const { model, modelId, providerOptions } = provider.model(tier, recordedModel);
    const tokensBefore = tokensUsed(rec);
    let text = ""; // the reply so far
    const toolCalls: ToolCallRecord[] = [];
    const targets = new Map<string, string>(); // tool call id -> what it asked for
    const usage = { inputTokens: 0, outputTokens: 0 }; // this turn's tokens, all steps
    let lastFinish: string | undefined; // why the most recent step ended ("stop", "tool-calls", ...)
    let contextTokens: number | null = null; // the latest step's input tokens: the size of the request
    let providerError: unknown;

    // Record a tool call's outcome and show it in the browser.
    const toolDone = (id: string, tool: string, ok: boolean, error?: string) => {
      const target = targets.get(id) ?? "";
      toolCalls.push({ tool, target, ok, ...(error ? { error } : {}) });
      emit({ type: "tool", id, kind: tool, target, ok });
    };

    // ---------------- STEERING (messages the candidate sends while the reply streams) ----------------
    // Per steer we keep its text, the SDK's promise of an outcome, and, once the SDK has
    // added it, how much reply text came before it (`atChar`), so the history and the
    // chat can put it back at the right place in the reply.
    const steering = experimental_createSteering();
    const steers: { id: string; text: string; outcome: Promise<SteeringOutcome>; atChar?: number }[] = [];
    running.set(rec.id, {
      steer: (t) => {
        const id = `${promptSeq}-${steers.length + 1}`; // unique within the attempt's log
        steers.push({ id, text: t, outcome: steering.steer(t, { id }) }); // no `interrupt`: see design.md
        return id;
      },
      stop: (reason = "stopped") => stop(reason),
      steersAccepted: () => steers.length,
      tokensSoFar: () => usage.inputTokens + usage.outputTokens,
    });

    try {
      const result = streamText({
        model,
        system: sys.text,
        messages,
        // The three read-only tools in full-repo mode; NO tools at all in current-file mode.
        ...(s.context === "full-repo" ? { tools: createTools(root) } : {}),
        // Explicit limits, never the SDK's defaults. The SDK checks these after each step,
        // BEFORE calling the model again: stop after 8 steps, or once the token cap is reached
        // (counted from the SDK's own per-step usage). So no request is made past the cap.
        stopWhen: [
          isStepCount(L.maxToolSteps),
          ({ steps }) => tokensBefore + steps.reduce((n, st) => n + (st.usage.inputTokens ?? 0) + (st.usage.outputTokens ?? 0), 0) >= s.tokenCap,
        ],
        // THE LAST STEP ALWAYS ANSWERS. Without this, a model that keeps asking for files uses
        // all 8 steps on tools and the turn ends with no text at all. So on the last step
        // (numbered from 0) the tools are switched off (`toolChoice: "none"`, which Gemini
        // receives as "no function calls") and the system prompt gets one more line telling
        // the model to answer from what it has read. Steering messages are left untouched.
        // Only full-repo mode has tools, so current-file turns never need this.
        prepareStep: ({ stepNumber }) =>
          s.context === "full-repo" && stepNumber === L.maxToolSteps - 1
            ? { toolChoice: "none", instructions: `${sys.text}\n\n${LAST_STEP_NOTE}` }
            : {},
        // Settings only this provider understands (for Claude: effort and the thinking
        // block binding), sent unchanged on every step. None for Gemini.
        ...(providerOptions ? { providerOptions } : {}),
        maxOutputTokens: L.maxOutputTokens,
        maxRetries: 0, // a failed call is reported (and not charged); the candidate can ask again
        abortSignal: controller.signal,
        experimental_steering: steering,
        // Errors are also read from the stream below. This keeps the first one and stops the
        // SDK from printing the raw error (which we log ourselves, redacted).
        onError: ({ error }) => {
          if (!controller.signal.aborted && providerError === undefined) providerError = error;
        },
      });

      // Each "part" is one small piece of the model's output, in order.
      for await (const part of result.stream) {
        switch (part.type) {
          case "text-delta": { // a few more characters of the answer
            const shown = trailerFilter ? trailerFilter.push(part.text) : part.text;
            if (shown) {
              text += shown;
              emit({ type: "text", delta: shown });
            }
            break;
          }
          case "tool-call": // the model asks for a tool; remember what it asked for
            targets.set(part.toolCallId, describeTarget(part.toolName, part.input));
            break;
          case "tool-result": { // our tool answered (possibly with a refusal)
            const refusal = refusalOf(part.output);
            toolDone(part.toolCallId, part.toolName, refusal === undefined, refusal);
            break;
          }
          case "tool-error": // the call never ran: unknown tool name, or input of the wrong shape
            toolDone(part.toolCallId, part.toolName, false, "the tool call was not valid");
            break;
          case "steering-message": { // the SDK added a steer; it comes before that step's output
            const st = steers.find((x) => x.id === part.id);
            if (st) st.atChar = text.length;
            emit({ type: "steer", id: part.id, delivered: true, step: part.stepNumber });
            break;
          }
          case "finish-step": // one trip to the model ended: count tokens, restart the call timer
            usage.inputTokens += part.usage.inputTokens ?? 0;
            usage.outputTokens += part.usage.outputTokens ?? 0;
            // Each step sends the whole conversation so far, so the latest step's input is
            // how full the model's context window is now.
            if (part.usage.inputTokens !== undefined) contextTokens = part.usage.inputTokens;
            lastFinish = part.finishReason;
            clearTimeout(callTimer);
            callTimer = setTimeout(() => stop("timeout"), callMs);
            break;
          case "error": // the provider failed
            if (!controller.signal.aborted && providerError === undefined) providerError = part.error;
            break;
        }
      }
    } catch (err) {
      // Thrown errors after we pulled the switch are just the abort echoing back.
      if (!controller.signal.aborted && providerError === undefined) providerError = err;
    } finally {
      running.delete(rec.id); // from here on, steer and stop are refused: the reply is over
      clearTimeout(turnTimer);
      clearTimeout(callTimer);
      clientGone.removeEventListener("abort", onGone);
      serverStops?.removeEventListener("abort", onRestart);
    }
    // A drawn turn: text held back as a possible start of the marker turned out not to be one.
    const heldBack = trailerFilter?.end();
    if (heldBack) {
      text += heldBack;
      emit({ type: "text", delta: heldBack });
    }

    // Every steer now has an outcome (the SDK settles them all when the run ends). Report
    // the ones that weren't delivered, so the browser can offer them as the next prompt.
    // Each steer is kept with its outcome and whether it used a message, by the same rule
    // as the prompt: a delivered steer counts only if reply text came after it.
    // A model that asks for a tool on the last step anyway (the tools were switched off
    // there, see prepareStep above) makes the SDK raise ToolChoiceViolationError. That is
    // the step limit, not a provider failure: keep what was written and say why it ended.
    // The SDK reports steers still waiting at that moment as ended by "error"; for the
    // candidate they simply came too late, like any steer that misses the step limit.
    const ignoredLastStep = ToolChoiceViolationError.isInstance(providerError);
    if (ignoredLastStep) {
      providerError = undefined;
      lastFinish = "tool-calls";
    }
    const steerLog = await Promise.all(
      steers.map(async (st) => {
        const settled = await settle(st.outcome);
        const r = ignoredLastStep && !settled.delivered && settled.reason === "error" ? { ...settled, reason: "stop-condition" as const } : settled;
        if (!r.delivered) emit({ type: "steer", id: st.id, delivered: false, reason: r.reason });
        else if (st.atChar === undefined) {
          // Delivered without us seeing its stream part (not expected): place it at the end.
          st.atChar = text.length;
          emit({ type: "steer", id: st.id, delivered: true, step: r.step });
        }
        return { st, r, charged: r.delivered && text.slice(st.atChar).trim() !== "" };
      }),
    );

    // ---------------- 6. FINISH ----------------
    // The end reason: a pulled switch says why; otherwise an error; otherwise, if the last
    // step still wanted tools, one of the two stop conditions ended it early (the token cap
    // if it was reached, else the step limit); otherwise a normal finish. A turn can
    // overshoot the cap by at most the step that reached it, so the cap is approximate.
    const capReached = tokensBefore + usage.inputTokens + usage.outputTokens >= s.tokenCap;
    const endReason: EndReason = controller.signal.aborted
      ? (controller.signal.reason as EndReason)
      : providerError !== undefined
        ? "provider-error"
        : lastFinish === "content-filter"
          ? "declined" // the provider refused the request on safety grounds: not an error, not a normal end
          : lastFinish === "tool-calls"
            ? capReached ? "token-cap" : "step-limit"
            : "complete";

    let classified: ClassifiedError | null = null;
    if (endReason === "provider-error") {
      classified = classifyProviderError(providerError, provider.id, modelId, status.keySource);
      // Raw details to the server console only, with the key (and anything like one) masked.
      logProviderError(providerError, classified.kind, rec.id, assistant.keys.all());
    }

    let note = noteFor(endReason, classified, lastFinish);
    // A reply that finished normally but used the last of the tokens still says so.
    if (note === null && capReached) {
      note = "This attempt has now reached its token cap. No more prompts can be sent.";
    }
    // One message is used only when the candidate actually got some reply text, plus one
    // for each steer that was charged above.
    const charged = text.trim() !== "";
    const before = usageOf(rec);
    const nextUsage = {
      messagesUsed: before.messagesUsed + (charged ? 1 : 0) + steerLog.filter((s) => s.charged).length,
      inputTokens: before.inputTokens + usage.inputTokens,
      outputTokens: before.outputTokens + usage.outputTokens,
    };
    let updated: AttemptRecord = { ...rec, assistantUsage: nextUsage };
    try {
      updated = await deps.store.update(rec.id, { assistantUsage: nextUsage });
    } catch (e) {
      console.error(`[assistant] could not save usage for attempt ${rec.id}:`, e instanceof Error ? e.message : e);
    }

    // One `steer` event per steering message, before the reply event: its text, whether it
    // reached the model (at which step, after how much reply text) or why not, and whether
    // it used a message.
    for (const { st, r, charged: steerCharged } of steerLog) {
      try {
        await deps.store.appendEvent(rec.id, "steer", {
          promptSeq,
          id: st.id,
          text: st.text,
          delivered: r.delivered,
          step: r.delivered ? r.step : null,
          reason: r.delivered ? null : r.reason,
          atChar: r.delivered ? (st.atChar ?? null) : null,
          charged: steerCharged,
        });
      } catch (e) {
        console.error(`[session-log] could not record a steer for attempt ${rec.id}:`, e instanceof Error ? e.message : e);
      }
    }

    // A drawn turn whose reply ends with a readable trailer planted a flaw: one event,
    // before the reply event, with the assistant's own description of it. A drawn turn
    // without one (no change proposed, stopped, ignored) records nothing.
    if (flaw && trailerFilter) {
      const parsed = parseTrailer(trailerFilter.trailer());
      if (parsed.ok) {
        const t = parsed.trailer;
        const tr = trackability(t.flawed, extractCodeBlocks(text), textFiles(baselineDir(deps.store, rec.id)));
        try {
          await deps.store.appendEvent(rec.id, "planted-flaw", {
            promptSeq,
            kind: t.kind,
            requestedKind: flaw,
            file: t.file,
            summary: t.summary,
            flawed: t.flawed,
            correct: t.correct,
            block: tr.block,
            trackable: tr.trackable,
            reason: tr.trackable ? null : tr.reason,
          });
        } catch (e) {
          console.error(`[session-log] could not record a planted flaw for attempt ${rec.id}:`, e instanceof Error ? e.message : e);
        }
      }
    }

    // The reply event: everything a report needs, and nothing secret. Tool calls are
    // listed by kind, target and outcome; their results (file contents) are not stored.
    let replySeq: number | null = null;
    try {
      const ev = await deps.store.appendEvent(rec.id, "reply", {
        promptSeq,
        text,
        blocks: extractCodeBlocks(text),
        toolCalls,
        usage,
        contextTokens,
        modelId,
        tier,
        provider: provider.id,
        promptVersion: sys.version,
        endReason,
        note,
        charged,
        durationMs: Date.now() - started,
        // A fallible round only: the kind requested on this prompt, or null when it was not drawn.
        ...(s.fallible ? { flawRequested: flaw } : {}),
        ...(classified ? { error: classified } : {}),
      });
      replySeq = ev.seq;
    } catch (e) {
      console.error(`[session-log] could not record a reply for attempt ${rec.id}:`, e instanceof Error ? e.message : e);
    }

    // Tell the browser how it ended. A provider error with no text at all is an `error`
    // (nothing to show, nothing charged); everything else is `done` with an optional note.
    if (classified && !charged) {
      emit({ type: "error", replySeq, message: classified.message, kind: classified.kind, charged: false, messagesLeft: messagesLeft(updated) });
    } else {
      emit({
        type: "done",
        replySeq,
        endReason,
        note,
        usage,
        charged,
        messagesLeft: messagesLeft(updated),
        tokensUsed: tokensUsed(updated),
        contextTokens,
      });
    }
  } finally {
    releaseTurn(rec.id); // always, even on an unexpected error, or the chat would stay locked
  }
}

/** The note shown under a reply that did not end normally. */
function noteFor(reason: EndReason, classified: ClassifiedError | null, lastFinish: string | undefined): string | null {
  switch (reason) {
    case "step-limit":
      return `Stopped: the assistant reached the limit of ${L.maxToolSteps} tool steps for one prompt.`;
    case "token-cap":
      return "Stopped: this attempt reached its token cap. No more prompts can be sent.";
    case "timeout":
      return "Stopped: the assistant took too long to answer.";
    case "client-gone":
      return "Stopped: the page was closed before the reply finished.";
    case "stopped":
      return "Stopped: you stopped the reply.";
    case "time-up":
      return "Stopped: time ran out for this round.";
    case "restart":
      return "Stopped: the service was restarted. Ask again in a minute.";
    case "declined":
      return "The provider declined this request.";
    case "provider-error":
      return classified?.message ?? "The AI provider returned an error.";
    default:
      // A normal end, except when the model ran out of room for its answer.
      return lastFinish === "length" ? "The reply reached the length limit for one answer and was cut off." : null;
  }
}
