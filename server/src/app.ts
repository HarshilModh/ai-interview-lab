import express, { type NextFunction, type Request, type Response } from "express";
import {
  logEvent, requireActive, requireAttempt, startAttempt, viewAttempt, workspaceDir, type Deps,
} from "./attempts.js";
import { listChallenges, toPublic } from "./challenges.js";
import { HttpError } from "./errors.js";
import { abandonAttempt, finishAttempt, reportFor, resumeFinalRun, submitExplanations } from "./finish.js";
import { getHealth } from "./health.js";
import { isRunning, runTests } from "./runner.js";
import { readTree, readWorkspaceFile, resolveInside, writeWorkspaceFile } from "./workspace.js";

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (h: Handler) => (req: Request, res: Response, next: NextFunction) => {
  h(req, res).catch(next);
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

export const LOCAL_HOSTS = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

export function createApp(deps: Deps) {
  const app = express();
  app.disable("x-powered-by");

  // Local phase: refuse requests addressed to any other host name, which blocks
  // a web page from reaching this server through DNS rebinding.
  app.use((req, res, next) => {
    if (!LOCAL_HOSTS.test(req.headers.host ?? "")) {
      res.status(403).json({ error: "this server only answers local requests" });
      return;
    }
    next();
  });
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", wrap(async (_req, res) => {
    res.json(await getHealth(deps.sandbox));
  }));

  app.get("/api/challenges", wrap(async (_req, res) => {
    res.json({ challenges: listChallenges().map(toPublic) });
  }));

  app.post("/api/attempts", wrap(async (req, res) => {
    const rec = await startAttempt(deps, req.body?.challengeId);
    const { challenge } = await requireAttempt(deps.store, rec.id);
    res.status(201).json(await viewAttempt(deps, rec, challenge));
  }));

  app.get("/api/attempts/:id", wrap(async (req, res) => {
    const { rec, challenge } = await requireAttempt(deps.store, req.params.id);
    // A final run interrupted by a restart is completed here, in the background.
    if (rec.status === "finishing") resumeFinalRun(deps, rec, challenge, await deps.store.readEvents(rec.id));
    res.json({ ...(await viewAttempt(deps, rec, challenge)), running: isRunning(rec.id) });
  }));

  // Abandon: end without a final run or explanations.
  app.delete("/api/attempts/:id", wrap(async (req, res) => {
    const { rec, challenge } = await requireAttempt(deps.store, req.params.id);
    const ended = await abandonAttempt(deps, rec, challenge);
    res.json(await viewAttempt(deps, ended, challenge));
  }));

  // Finish: server-sent events for the final run, like test-runs.
  app.post("/api/attempts/:id/finish", wrap(async (req, res) => {
    const { rec, challenge } = await requireAttempt(deps.store, req.params.id);
    const { send, opened } = sseWriter(res);
    try {
      await finishAttempt(deps, rec, challenge, (e) => {
        if (e.type === "output") send("output", { chunk: e.chunk });
        else send("result", e);
      });
    } catch (e) {
      if (!opened()) throw e;
      send("error", { message: e instanceof HttpError ? e.message : "the final test run failed unexpectedly" });
    }
    res.end();
  }));

  app.post("/api/attempts/:id/explanations", wrap(async (req, res) => {
    const { rec, challenge } = await requireAttempt(deps.store, req.params.id);
    const ended = await submitExplanations(deps, rec, challenge, req.body);
    res.json(await viewAttempt(deps, ended, challenge));
  }));

  app.get("/api/attempts/:id/report", wrap(async (req, res) => {
    const { rec, challenge } = await requireAttempt(deps.store, req.params.id);
    res.json(await reportFor(deps, rec, challenge));
  }));

  app.get("/api/attempts/:id/tree", wrap(async (req, res) => {
    const { rec } = await requireAttempt(deps.store, req.params.id);
    res.json({ tree: readTree(workspaceDir(deps.store, rec.id)) });
  }));

  app.get("/api/attempts/:id/file", wrap(async (req, res) => {
    const { rec } = await requireAttempt(deps.store, req.params.id);
    const p = req.query.path;
    res.json({ path: p, ...readWorkspaceFile(workspaceDir(deps.store, rec.id), p) });
  }));

  app.put("/api/attempts/:id/file", wrap(async (req, res) => {
    const { rec } = await requireAttempt(deps.store, req.params.id);
    requireActive(rec);
    const content = req.body?.content;
    const baseVersion = req.body?.baseVersion;
    const result = writeWorkspaceFile(workspaceDir(deps.store, rec.id), req.query.path, content, {
      baseVersion: baseVersion === null || typeof baseVersion === "string" ? baseVersion : undefined,
      force: req.body?.force === true,
    });
    // Snapshot and log after the write has succeeded; neither can fail the save.
    try {
      const hash = await deps.store.putSnapshot(rec.id, content);
      await logEvent(deps.store, rec.id, "file-save", {
        path: String(req.query.path),
        bytes: Buffer.byteLength(content),
        snapshot: hash,
        overwroteChange: result.overwroteChange,
      });
    } catch (e) {
      console.error(`[session-log] could not snapshot a save for attempt ${rec.id}:`, e instanceof Error ? e.message : e);
    }
    res.json({ ok: true, version: result.version });
  }));

  // Events the browser reports. Only these two types are accepted from it;
  // everything else in the log is written by the server itself.
  app.post("/api/attempts/:id/events", wrap(async (req, res) => {
    const { rec } = await requireAttempt(deps.store, req.params.id);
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
    }
    await logEvent(deps.store, rec.id, type, data);
    res.status(202).json({ ok: true });
  }));

  // Server-sent events: `output` chunks while the tests run, then one `result`.
  app.post("/api/attempts/:id/test-runs", wrap(async (req, res) => {
    const { rec, challenge } = await requireAttempt(deps.store, req.params.id);
    requireActive(rec);
    if (isRunning(rec.id)) throw new HttpError(409, "a test run is already in progress");
    const { send, opened } = sseWriter(res);
    try {
      await runTests(deps, rec, challenge, (e) => {
        if (e.type === "output") send("output", { chunk: e.chunk });
        else send("result", e);
      });
    } catch (e) {
      if (!opened()) throw e;
      send("error", { message: e instanceof HttpError ? e.message : "the test run failed unexpectedly" });
    }
    res.end();
  }));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, ...err.extra });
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
