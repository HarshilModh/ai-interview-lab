import express, { type NextFunction, type Request, type Response } from "express";
import {
  logEvent, requireActive, requireAttempt, startAttempt, templatesOf, viewAttempt, workspaceDir, type Deps,
} from "./attempts.js";
import { assistantFor, noProviderReason } from "./assistant/AIProvider.js";
import { pastDeadline, TIME_UP } from "./clock.js";
import { sortTemplates, toPublicTemplate } from "./templates.js";
import { assistantView } from "./assistant/attemptSettings.js";
import { matchPaste, type CodeBlock } from "./assistant/codeBlocks.js";
import { conversationFromEvents } from "./assistant/conversation.js";
import { removeKey, saveKey, settingsView } from "./assistant/keySettings.js";
import { runTurn, steerTurn, stopTurn } from "./assistant/turn.js";
import { listChallenges, toPublic } from "./challenges.js";
import { isKnownHost, isOwnPage, requireOwner, requirePerson, type Person } from "./accounts/gate.js";
import { ASSISTANT_LIMITS } from "./config.js";
import { HttpError } from "./errors.js";
import { abandonAttempt, armDeadline, finishAttempt, finalRunOf, finishForTimeUp, reportFor, resumeFinalRun, submitExplanations } from "./finish.js";
import { getHealth } from "./health.js";
import { narrativeFor, writeNarrativeFor } from "./narrative/service.js";
import { fileAtStep, filesAtStep, timelineFor } from "./replay/read.js";
import { roundsOf } from "./rounds.js";
import { isRunning, runTests, type RunEvent } from "./runner.js";
import { SandboxError } from "./sandbox/Sandbox.js";
import { glanceAtFiles, pullFiles, withFiles } from "./sandbox/sync.js";
import { contentHash, type AttemptRecord } from "./store/Store.js";
import { isUnchecked } from "./workingCopy.js";
import { checkWorkspaceWrite, readTree, readWorkspaceFile, resolveInside } from "./workspace.js";

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (h: Handler) => (req: Request, res: Response, next: NextFunction) => {
  h(req, res).catch(next);
};

/** A check in front of routes: they run only when it does not throw. */
const wrapNext = (check: Handler) => (req: Request, res: Response, next: NextFunction) => {
  check(req, res).then(() => next(), next);
};

/** At most 30 browser-reported events per attempt per second. */
const clientEventWindows = new Map<string, { start: number; count: number }>();
function allowClientEvent(attemptId: string): boolean {
  const now = Date.now();
  const w = clientEventWindows.get(attemptId);
  if (!w || now - w.start >= 1000) {
    clientEventWindows.set(attemptId, { start: now, count: 1 });
    return true;
  }
  return ++w.count <= 30;
}

/** Server-sent events written lazily, so an error before the first event can still be a normal JSON error. */
function sseWriter(res: Response) {
  let open = false;
  return {
    opened: () => open,
    send(event: string, data: unknown) {
      if (!open) {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        open = true;
      }
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
  };
}

/**
 * Stream a test run (or the final run) as server-sent events: `output` chunks, then one `result`.
 * An error before the first event is thrown (a normal JSON error); after it, it becomes an `error` event.
 */
async function streamRun(res: Response, failMessage: string, run: (emit: (e: RunEvent) => void) => Promise<unknown>) {
  const { send, opened } = sseWriter(res);
  try {
    await run((e) => (e.type === "output" ? send("output", { chunk: e.chunk }) : send("result", e)));
  } catch (e) {
    if (!opened()) throw e;
    send("error", { message: e instanceof HttpError || e instanceof SandboxError ? e.message : failMessage });
  }
  res.end();
}

export function createApp(deps: Deps) {
  const app = express();
  app.disable("x-powered-by");
  const { accounts } = deps;

  // Refuse requests addressed to any other host name, which blocks a web page
  // from reaching this server through DNS rebinding.
  app.use((req, res, next) => {
    if (!isKnownHost(accounts, req.headers.host)) {
      res.status(403).json({ error: "this server only answers local requests" });
      return;
    }
    next();
  });

  // ---------------- THE GATE OF HOSTED MODE ----------------
  // Everything registered below it needs a sign-in, so a new route is closed until it is moved
  // above. Local mode has no accounts and no gate.
  if (accounts) {
    app.use("/api", (req, res, next) => {
      res.setHeader("Cache-Control", "no-store"); // after signing out, going back shows nothing kept by the browser
      const changes = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      if (changes && !isOwnPage(accounts, req.headers.origin)) throw new HttpError(403, "this request did not come from the application's own page");
      next();
    });
    app.all("/api/auth/*", wrap(async (req, res) => {
      const leaving = req.path === "/api/auth/sign-out" ? await accounts.whoIs(req) : null;
      await accounts.handle(req, res);
      if (leaving && res.statusCode < 400) await deps.onSignOut?.(leaving.session);
    }));
  }
  app.get("/api/me", wrap(async (req, res) => {
    const person = await accounts?.whoIs(req, res);
    res.json(accounts ? { mode: "hosted", user: person ? { name: person.name, email: person.email } : null } : { mode: "local" });
  }));
  if (accounts) {
    app.use("/api", wrapNext(async (req, res) => {
      res.locals.person = await requirePerson(accounts, req, res);
    }));
    app.use("/api/attempts/:id", wrapNext((req, res) => requireOwner(deps.store, req.params.id, res.locals.person as Person)));
  }
  app.use(express.json({ limit: "2mb" }));

  /** Who asks, in hosted mode. */
  const personId = (res: Response) => (res.locals.person as Person | undefined)?.id;
  /** The assistant of whoever asks. A round's own assistant is found by the round's owner instead. */
  const assistantOf = (res: Response) => assistantFor(deps, personId(res));

  app.get("/api/health", wrap(async (_req, res) => {
    res.json(await getHealth(deps.sandbox));
  }));

  /**
   * Load an attempt for a request. The backstop for time running out: an active attempt
   * past its deadline starts being finished now (once; see finishForTimeUp), in case its
   * timer was missed. Writes are refused by requireActive in the same moment.
   */
  const attemptFor = async (id: string) => {
    const found = await requireAttempt(deps, id);
    if (found.rec.status === "active" && pastDeadline(found.rec.deadline)) void finishForTimeUp(deps, found.rec.id);
    return found;
  };

  /** The attempt's workspace, with what its sandbox changed. Once the round is over there is only the server's copy. */
  const currentWorkspace = async (rec: AttemptRecord, query: express.Request["query"]) => {
    // `auto`: the page looks by itself, for example because its window is in front again.
    if (rec.status === "active") await (query.auto === "1" && !isUnchecked(deps.store, rec.id) ? glanceAtFiles : pullFiles)(deps.sandbox, rec.id);
    return workspaceDir(deps.store, rec.id);
  };

  app.get("/api/challenges", wrap(async (_req, res) => {
    res.json({ challenges: listChallenges().map(toPublic) });
  }));

  // The round templates, as the setup screen shows them: the rules and whether the assistant
  // may be wrong, never the fallible rate or the cap. A template that cannot be started now
  // says why.
  app.get("/api/templates", wrap(async (_req, res) => {
    const assistant = await assistantOf(res);
    const modes = new Set(listChallenges().map((c) => c.mode as string));
    const usable = !!assistant.defaultProvider();
    res.json({
      templates: sortTemplates(templatesOf(deps)).map((t) => {
        let reason: string | null = null;
        if (t.mode !== "any" && !modes.has(t.mode)) {
          reason = `This round needs a ${t.mode === "staged" ? "staged" : "bug-fix"} challenge, and none is installed.`;
        } else if (t.assistant.enabled && t.assistant.locked && !usable) {
          reason = `This round needs an assistant. ${noProviderReason(assistant)}`;
        }
        return { ...toPublicTemplate(t), available: reason === null, unavailableReason: reason };
      }),
    });
  }));

  // "My rounds". Local mode has no accounts, so there it does not exist.
  if (accounts) {
    app.get("/api/attempts", wrap(async (req, res) => {
      const { before } = req.query;
      res.json(await roundsOf(deps.store, personId(res)!, typeof before === "string" ? before : undefined));
    }));
  }

  app.post("/api/attempts", wrap(async (req, res) => {
    const rec = await startAttempt(deps, req.body?.challengeId, req.body?.assistant, req.body?.templateId, personId(res));
    armDeadline(deps, rec);
    const { challenge } = await requireAttempt(deps, rec.id);
    res.status(201).json(await viewAttempt(deps, rec, challenge));
  }));

  app.get("/api/attempts/:id", wrap(async (req, res) => {
    const { rec, challenge } = await attemptFor(req.params.id);
    // A final run interrupted by a restart is completed here, in the background.
    if (rec.status === "finishing") resumeFinalRun(deps, rec, challenge, await deps.store.readEvents(rec.id));
    res.json({ ...(await viewAttempt(deps, rec, challenge)), running: isRunning(rec.id) });
  }));

  // Abandon: end without a final run or explanations.
  app.delete("/api/attempts/:id", wrap(async (req, res) => {
    const { rec, challenge } = await attemptFor(req.params.id);
    const ended = await abandonAttempt(deps, rec, challenge);
    res.json(await viewAttempt(deps, ended, challenge));
  }));

  // Finish: server-sent events for the final run, like test-runs.
  app.post("/api/attempts/:id/finish", wrap(async (req, res) => {
    const { rec, challenge } = await attemptFor(req.params.id);
    // Past the deadline the server is finishing it already (started by attemptFor).
    if (rec.status === "active" && pastDeadline(rec.deadline)) throw new HttpError(409, TIME_UP, { timeUp: true });
    await streamRun(res, "the final test run failed unexpectedly", (emit) => finishAttempt(deps, rec, challenge, emit));
  }));

  app.post("/api/attempts/:id/explanations", wrap(async (req, res) => {
    const { rec, challenge } = await attemptFor(req.params.id);
    const ended = await submitExplanations(deps, rec, challenge, req.body);
    res.json(await viewAttempt(deps, ended, challenge));
  }));

  // The final run, for a page that did not stream it (the server finished the round itself). Null when there is none.
  app.get("/api/attempts/:id/final-run", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    res.json({ finalRun: await finalRunOf(deps, rec) });
  }));

  app.get("/api/attempts/:id/report", wrap(async (req, res) => {
    const { rec, challenge } = await attemptFor(req.params.id);
    res.json(await reportFor(deps, rec, challenge));
  }));

  // The session as replay steps; refused (409) until the attempt has ended, like the report.
  app.get("/api/attempts/:id/replay", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    res.json(await timelineFor(deps.store, rec));
  }));

  // The files that differ from the starting repository at a step, and one file's content then.
  app.get("/api/attempts/:id/replay/files", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    res.json(await filesAtStep(deps.store, rec, req.query.at));
  }));

  app.get("/api/attempts/:id/replay/file", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    res.json(await fileAtStep(deps.store, rec, req.query.at, req.query.path));
  }));

  // The narrative: the model's reading of an ended attempt, written only when asked for.
  app.get("/api/attempts/:id/narrative", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    res.json(await narrativeFor(deps, rec));
  }));

  app.post("/api/attempts/:id/narrative", wrap(async (req, res) => {
    const { rec, challenge } = await attemptFor(req.params.id);
    res.json(await writeNarrativeFor(deps, rec, challenge));
  }));

  app.get("/api/attempts/:id/tree", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    res.json({ tree: readTree(await currentWorkspace(rec, req.query)) });
  }));

  app.get("/api/attempts/:id/file", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    const p = req.query.path;
    res.json({ path: p, ...readWorkspaceFile(await currentWorkspace(rec, req.query), p) });
  }));

  app.put("/api/attempts/:id/file", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    requireActive(rec);
    const content = req.body?.content;
    const baseVersion = req.body?.baseVersion;
    // The round may have been finished while the save waited for something.
    const stillActive = async () => requireActive((await deps.store.get(rec.id)) ?? rec);
    // One save at a time, and none while the sandbox's files are being brought here.
    const save = await withFiles(deps.sandbox, rec.id, async (files) => {
      await stillActive();
      await files.pull();
      const checked = checkWorkspaceWrite(workspaceDir(deps.store, rec.id), req.query.path, content, {
        baseVersion: baseVersion === null || typeof baseVersion === "string" ? baseVersion : undefined,
        force: req.body?.force === true,
      });
      // The sandbox first: when it cannot be reached, nothing was saved and the save can be tried again.
      await files.push([{ path: checked.path, content: Buffer.from(checked.content) }]);
      await stillActive();
      checked.write();
      // Snapshot and log after the write has succeeded; neither can fail the save. The snapshot is
      // not waited for by itself: the entry follows it, and logEvent waits only so long.
      deps.store.putSnapshot(rec.id, checked.content).catch((e) => {
        console.error(`[session-log] could not snapshot a save for attempt ${rec.id}:`, e instanceof Error ? e.message : e);
      });
      await logEvent(deps.store, rec.id, "file-save", {
        path: String(req.query.path),
        bytes: Buffer.byteLength(checked.content),
        snapshot: contentHash(checked.content),
        overwroteChange: checked.overwroteChange,
      });
      return checked;
    });
    res.json({ ok: true, version: save.version });
  }));

  // Events the browser reports. Only these two types are accepted from it;
  // everything else in the log is written by the server itself.
  app.post("/api/attempts/:id/events", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    requireActive(rec);
    const type = req.body?.type;
    if (type !== "file-open" && type !== "paste") throw new HttpError(400, "this event type cannot be reported");
    if (!allowClientEvent(rec.id)) throw new HttpError(429, "too many events");
    const d = req.body?.data ?? {};
    resolveInside(workspaceDir(deps.store, rec.id), d.path); // rejects paths outside the workspace
    const count = (v: unknown) => Math.max(0, Math.min(10_000_000, Math.floor(Number(v)) || 0));
    const data: Record<string, unknown> = { path: String(d.path), source: "browser" };
    if (type === "paste") {
      data.chars = count(d.chars);
      data.lines = count(d.lines);
      // PASTE MATCHING. When the browser sends the pasted text, compare it with the code
      // blocks of this attempt's earlier replies and log which one it came from (if any).
      // The text itself is only used here: it is never written to the log.
      if (typeof d.text === "string") {
        if (d.text.length > ASSISTANT_LIMITS.pasteMatchChars) {
          data.tooLargeToMatch = true; // too big to compare; the size above is still logged
        } else {
          // Each reply event stored its fenced blocks when it ended; its seq names the reply.
          const replies = (await deps.store.readEvents(rec.id))
            .filter((e) => e.type === "reply" && Array.isArray(e.data.blocks))
            .map((e) => ({ replySeq: e.seq, blocks: e.data.blocks as CodeBlock[] }));
          data.match = matchPaste(d.text, replies); // { replySeq, block, kind } or null
        }
      }
    }
    await logEvent(deps.store, rec.id, type, data);
    res.status(202).json({ ok: true });
  }));

  // Server-sent events: `output` chunks while the tests run, then one `result`.
  app.post("/api/attempts/:id/test-runs", wrap(async (req, res) => {
    const { rec, challenge } = await attemptFor(req.params.id);
    requireActive(rec);
    if (isRunning(rec.id)) throw new HttpError(409, "a test run is already in progress");
    await streamRun(res, "the test run failed unexpectedly", (emit) => runTests(deps, rec, challenge, emit));
  }));

  // ---------------- THE ASSISTANT ----------------

  // One turn: the candidate's prompt in, the reply out as server-sent events
  // (`start`, `text`, `tool`, `steer`, then `done` or `error`). Checks fail as plain JSON.
  app.post("/api/attempts/:id/assistant/turns", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    const { send, opened } = sseWriter(res);
    // Fires if the browser goes away before the reply is finished, which stops the model.
    const gone = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) gone.abort();
    });
    try {
      await runTurn(deps, rec, req.body, ({ type, ...data }) => {
        if (!res.destroyed) send(type, data);
      }, gone.signal);
    } catch (e) {
      if (!opened()) throw e; // before the stream: a normal JSON error
      if (!res.destroyed) {
        send("error", { message: e instanceof HttpError ? e.message : "the assistant failed unexpectedly", kind: "other", charged: false });
      }
    }
    if (!res.destroyed) res.end();
  }));

  // While a reply streams: add a steering message to it (its outcome arrives on the
  // turn's own stream as a `steer` event), or stop it. 202: accepted, not yet done.
  app.post("/api/attempts/:id/assistant/turns/current/steer", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    res.status(202).json(steerTurn(rec, req.body));
  }));
  app.post("/api/attempts/:id/assistant/turns/current/stop", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    stopTurn(rec);
    res.status(202).json({ stopping: true });
  }));

  // The conversation so far, rebuilt from the session log (after a reload or a restart).
  app.get("/api/attempts/:id/assistant/conversation", wrap(async (req, res) => {
    const { rec } = await attemptFor(req.params.id);
    res.json({ turns: conversationFromEvents(await deps.store.readEvents(rec.id)), assistant: assistantView(rec) });
  }));

  // The settings screen. No response ever contains the key.
  app.get("/api/assistant/settings", wrap(async (_req, res) => {
    res.json(settingsView(await assistantOf(res)));
  }));
  // One pair of routes per provider; each changes only that provider's key.
  for (const provider of ["gemini", "claude"] as const) {
    app.put(`/api/assistant/settings/${provider}-key`, wrap(async (req, res) => {
      res.json(await saveKey(await assistantOf(res), provider, req.body));
    }));
    app.delete(`/api/assistant/settings/${provider}-key`, wrap(async (_req, res) => {
      res.json(await removeKey(await assistantOf(res), provider));
    }));
  }

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, ...err.extra });
      return;
    }
    if (err instanceof SandboxError) {
      res.status(503).json({ error: err.message });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: "request body is not valid JSON" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
