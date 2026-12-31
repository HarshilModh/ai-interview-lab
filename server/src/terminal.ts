import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { isKnownHost, isOwnPage, requireOwner, signedIn, whoAsks } from "./accounts/gate.js";
import { logEvent, metaDir, requireAttempt, specFor, type Deps } from "./attempts.js";
import { config } from "./config.js";
import { HttpError } from "./errors.js";
import { pastDeadline } from "./clock.js";
import { decodeCommand, MarkerParser } from "./markers.js";
import { SandboxError, type Shell } from "./sandbox/Sandbox.js";
import { pullFiles } from "./sandbox/sync.js";
import { RESTARTING } from "./work.js";
import { requireSandboxTime } from "./sandboxTime.js";
import { ensureRoundSandbox } from "./workingCopy.js";

const ROUTE = /^\/api\/attempts\/([a-z0-9]{6,40})\/terminal(?:\?(.*))?$/;
/** The way to the server may close a connection on which nothing is sent. A ping is not use: a quiet round is still paused. */
export const PING_EVERY_MS = 30_000;
/** The WebSocket code for "Service Restart". The page connects again by itself when it sees it. */
const RESTART = 1012;
/** The page sends keys and pasted text, of which at most 64 K characters are taken. */
const MAX_MESSAGE_BYTES = 1024 * 1024;
const TRANSCRIPT_CAP_BYTES = 20 * 1024 * 1024;

interface Session {
  id: number;
  attemptId: string;
  /** The sign-in it was opened with, in hosted mode. */
  signIn: string | null;
  ws: WebSocket;
  shell: Shell;
  shellPid: number | null;
  pending: { command: string; startedAt: number } | null;
  closed: boolean;
  close: (message: string, code?: number) => Promise<void>;
}

export interface Terminals {
  /** Close every terminal of an attempt (used before its sandbox is removed). Without a message, because the attempt has ended. */
  closeAttempt(attemptId: string, message?: string): Promise<void>;
  /** Close every terminal opened with a sign-in that has ended. */
  closeSignIn(signIn: string): Promise<void>;
  /** The server stops: close every terminal, and let the pages connect again. */
  closeAll(): Promise<void>;
  /** How many terminals are open for an attempt. */
  count(attemptId: string): number;
}

const clamp = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};

/**
 * Interactive terminals over WebSocket at /api/attempts/:id/terminal.
 * Browser to server: JSON text frames {type:"input",data} and {type:"resize",cols,rows}.
 * Server to browser: binary frames with terminal output; JSON text frames for
 * {type:"cmd"} (a command finished), {type:"exit"} and {type:"error",message}.
 */
export function attachTerminals(server: http.Server, deps: Deps): Terminals {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const sessions = new Map<string, Set<Session>>();
  const transcriptBytes = new Map<string, number>();
  let nextSession = 1;
  let stopping = false;

  const refuse = (socket: Duplex, status: number, text: string) => {
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };

  server.on("upgrade", (req, socket, head) => {
    const m = ROUTE.exec(req.url ?? "");
    if (!m) return refuse(socket, 404, "Not Found");
    // Only this application's own page may open a terminal.
    if (!isKnownHost(deps.accounts, req.headers.host) || !isOwnPage(deps.accounts, req.headers.origin)) {
      return refuse(socket, 403, "Forbidden");
    }
    const query = new URLSearchParams(m[2] ?? "");
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (stopping) return reject(ws, RESTARTING);
      const ping = setInterval(() => ws.ping(), PING_EVERY_MS);
      ws.once("close", () => clearInterval(ping));
      void open(ws, req, m[1], clamp(query.get("cols"), 2, 500, 80), clamp(query.get("rows"), 2, 300, 24));
    });
  });

  /** Accept the socket, then say why and close: a browser cannot read a refused upgrade's reason. */
  const reject = (ws: WebSocket, message: string) => {
    if (stopping) message = RESTARTING;
    ws.send(JSON.stringify({ type: "error", message }));
    ws.close(stopping ? RESTART : 4001, message.slice(0, 120));
  };

  async function open(ws: WebSocket, req: http.IncomingMessage, attemptId: string, cols: number, rows: number): Promise<void> {
    let spec;
    let deadline: string | undefined;
    let signIn: string | null = null;
    try {
      // This connection does not pass through the gate in app.ts, so the same checks are made here.
      if (deps.accounts) {
        const person = signedIn(await whoAsks(deps.accounts, deps.requests, req));
        await requireOwner(deps.store, attemptId, person);
        signIn = person.session;
      }
      const { rec, challenge } = await requireAttempt(deps, attemptId);
      if (rec.status !== "active") return reject(ws, "This attempt has ended, so its terminal is closed.");
      if (pastDeadline(rec.deadline)) return reject(ws, "Time is up for this round, so its terminal is closed.");
      requireSandboxTime(deps, rec);
      deadline = rec.deadline;
      if ((sessions.get(attemptId)?.size ?? 0) >= config.maxTerminalsPerAttempt) {
        return reject(ws, `At most ${config.maxTerminalsPerAttempt} terminals can be open for one attempt.`);
      }
      const { todo } = await deps.sandbox.available();
      if (todo) return reject(ws, `${todo.short}, then reconnect.`);
      spec = specFor(deps.store, rec, challenge);
      await ensureRoundSandbox(deps, spec);
    } catch (e) {
      return reject(ws, e instanceof HttpError || e instanceof SandboxError ? e.message : "The terminal could not be started.");
    }
    if (ws.readyState !== ws.OPEN) return;

    let shell: Shell;
    try {
      shell = await deps.sandbox.openShell(attemptId, { cols, rows });
    } catch (e) {
      return reject(ws, e instanceof SandboxError ? e.message : "The terminal could not be started.");
    }
    // The page may have gone away while the shell was opening.
    if (ws.readyState !== ws.OPEN) return shell.kill();
    if (stopping) {
      shell.kill();
      return reject(ws, RESTARTING);
    }

    const id = nextSession++;
    const started = Date.now();
    const parser = new MarkerParser();
    const castFile = path.join(metaDir(deps.store, attemptId), "terminal", `${started}-${id}.cast`);
    let cast: fs.WriteStream | null = null;
    if (deps.recordTerminals) try {
      fs.mkdirSync(path.dirname(castFile), { recursive: true });
      cast = fs.createWriteStream(castFile, { flags: "a" });
      cast.on("error", () => { cast = null; });
      cast.write(JSON.stringify({ version: 2, width: cols, height: rows, timestamp: Math.floor(started / 1000) }) + "\n");
    } catch {
      cast = null; // recording must never stop the terminal from working
    }
    const record = (data: Buffer) => {
      if (!cast) return;
      const used = transcriptBytes.get(attemptId) ?? 0;
      if (used > TRANSCRIPT_CAP_BYTES) return;
      const line = JSON.stringify([(Date.now() - started) / 1000, "o", data.toString("utf8")]) + "\n";
      transcriptBytes.set(attemptId, used + line.length);
      cast.write(used + line.length > TRANSCRIPT_CAP_BYTES ? JSON.stringify([(Date.now() - started) / 1000, "o", "\r\n[transcript limit reached]\r\n"]) + "\n" : line);
    };

    const session: Session = {
      id, attemptId, signIn, ws, shell, shellPid: null, pending: null, closed: false,
      close: async (message: string, code = 1000) => {
        if (session.closed) return;
        session.closed = true;
        sessions.get(attemptId)?.delete(session);
        const goodbye = () => {
          if (ws.readyState !== ws.OPEN) return;
          ws.send(JSON.stringify({ type: "exit", message }));
          ws.close(code);
        };
        if (code === RESTART) goodbye(); // the page need not wait for the rest
        if (session.pending) {
          await logEvent(deps.store, attemptId, "terminal-cmd", {
            session: id, command: session.pending.command, exitStatus: null, durationMs: Date.now() - session.pending.startedAt,
          });
        }
        shell.kill();
        // Killing the client does not always end the shell inside the sandbox,
        // so end the shell's whole session there too.
        if (session.shellPid) {
          const pid = session.shellPid;
          await deps.sandbox.tidy(attemptId, `pkill -HUP -s ${pid} 2>/dev/null; sleep 0.3; pkill -KILL -s ${pid} 2>/dev/null; true`);
        }
        cast?.end();
        goodbye();
      },
    };
    if (!sessions.has(attemptId)) sessions.set(attemptId, new Set());
    sessions.get(attemptId)!.add(session);

    shell.onData((data) => {
      const { clean, markers } = parser.feed(data);
      for (const mk of markers) {
        if (mk.kind === "P") session.shellPid = clamp(mk.value, 1, 4_194_304, 0) || null;
        else if (mk.kind === "C") session.pending = { command: decodeCommand(mk.value), startedAt: Date.now() };
        else if (mk.kind === "D" && session.pending) {
          const { command, startedAt } = session.pending;
          session.pending = null;
          void logEvent(deps.store, attemptId, "terminal-cmd", {
            session: id, command, exitStatus: clamp(mk.value, 0, 255, 0), durationMs: Date.now() - startedAt,
          });
          // The page reads the files again when told, so they must be here first. If they could
          // not be brought here it is told anyway: its request then fails with the reason.
          const tell = () => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "cmd" })); };
          pullFiles(deps.sandbox, attemptId).then(tell, tell);
        }
      }
      if (clean.length) {
        record(clean);
        if (ws.readyState === ws.OPEN) ws.send(clean, { binary: true });
      }
    });
    shell.onExit((reason) => void session.close(reason ?? "The shell exited."));

    ws.on("message", (data, isBinary) => {
      if (isBinary || session.closed) return;
      let msg: any;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (msg?.type === "input" && typeof msg.data === "string" && msg.data.length <= 64 * 1024) {
        // Time ran out: no more input, even in the moment before the finish closes the terminal.
        if (pastDeadline(deadline)) {
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "error", message: "Time is up for this round." }));
          return;
        }
        shell.write(msg.data);
      }
      else if (msg?.type === "resize") {
        shell.resize({ cols: clamp(msg.cols, 2, 500, 80), rows: clamp(msg.rows, 2, 300, 24) });
      }
    });
    ws.on("close", () => void session.close("Disconnected."));
    ws.on("error", () => void session.close("Disconnected."));
  }

  return {
    async closeAttempt(attemptId: string, message = "This attempt has ended, so its terminal is closed.") {
      await Promise.all([...(sessions.get(attemptId) ?? [])].map((s) => s.close(message)));
    },
    async closeSignIn(signIn: string) {
      const all = [...sessions.values()].flatMap((s) => [...s]);
      await Promise.all(all.filter((s) => s.signIn === signIn).map((s) => s.close("You signed out, so this terminal is closed.")));
    },
    async closeAll() {
      stopping = true;
      await Promise.all([...sessions.values()].flatMap((s) => [...s]).map((s) => s.close(RESTARTING, RESTART)));
    },
    count: (attemptId: string) => sessions.get(attemptId)?.size ?? 0,
  };
}
