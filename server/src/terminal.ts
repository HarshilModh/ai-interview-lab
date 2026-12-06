import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import type { Duplex } from "node:stream";
import * as pty from "node-pty";
import { WebSocketServer, type WebSocket } from "ws";
import { LOCAL_HOSTS } from "./app.js";
import { logEvent, metaDir, requireAttempt, specFor, type Deps } from "./attempts.js";
import { config } from "./config.js";
import { HttpError } from "./errors.js";
import { pastDeadline } from "./clock.js";
import { decodeCommand, MarkerParser } from "./markers.js";

const ROUTE = /^\/api\/attempts\/([a-z0-9]{6,40})\/terminal(?:\?(.*))?$/;
const TRANSCRIPT_CAP_BYTES = 20 * 1024 * 1024;

interface Session {
  id: number;
  attemptId: string;
  ws: WebSocket;
  proc: pty.IPty;
  shellPid: number | null;
  pending: { command: string; startedAt: number } | null;
  closed: boolean;
  close: (message: string) => Promise<void>;
}

export interface Terminals {
  /** Close every terminal of an attempt (used before its sandbox is removed). */
  closeAttempt(attemptId: string): Promise<void>;
  /** How many terminals are open for an attempt. */
  count(attemptId: string): number;
}

function isLocalOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  try {
    return LOCAL_HOSTS.test(new URL(origin).host);
  } catch {
    return false;
  }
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
  const wss = new WebSocketServer({ noServer: true });
  const sessions = new Map<string, Set<Session>>();
  const transcriptBytes = new Map<string, number>();
  let nextSession = 1;

  const refuse = (socket: Duplex, status: number, text: string) => {
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };

  server.on("upgrade", (req, socket, head) => {
    const m = ROUTE.exec(req.url ?? "");
    if (!m) return refuse(socket, 404, "Not Found");
    // Only this application's own page on this machine may open a terminal.
    if (!LOCAL_HOSTS.test(req.headers.host ?? "") || !isLocalOrigin(req.headers.origin)) {
      return refuse(socket, 403, "Forbidden");
    }
    const query = new URLSearchParams(m[2] ?? "");
    wss.handleUpgrade(req, socket, head, (ws) => {
      void open(ws, m[1], clamp(query.get("cols"), 2, 500, 80), clamp(query.get("rows"), 2, 300, 24));
    });
  });

  /** Accept the socket, then say why and close: a browser cannot read a refused upgrade's reason. */
  const reject = (ws: WebSocket, message: string) => {
    ws.send(JSON.stringify({ type: "error", message }));
    ws.close(4001, message.slice(0, 120));
  };

  async function open(ws: WebSocket, attemptId: string, cols: number, rows: number): Promise<void> {
    let spec;
    let deadline: string | undefined;
    try {
      const { rec, challenge } = await requireAttempt(deps.store, attemptId);
      if (rec.status !== "active") return reject(ws, "This attempt has ended, so its terminal is closed.");
      if (pastDeadline(rec.deadline)) return reject(ws, "Time is up for this round, so its terminal is closed.");
      deadline = rec.deadline;
      if ((sessions.get(attemptId)?.size ?? 0) >= config.maxTerminalsPerAttempt) {
        return reject(ws, `At most ${config.maxTerminalsPerAttempt} terminals can be open for one attempt.`);
      }
      const a = await deps.sandbox.available();
      if (!a.engine) return reject(ws, "Docker is not running. Start your Docker engine, then reconnect.");
      if (a.image !== "current") return reject(ws, "Setup is incomplete. Run `npm run setup`, then reconnect.");
      spec = specFor(deps.store, rec, challenge);
      await deps.sandbox.ensure(spec);
    } catch (e) {
      return reject(ws, e instanceof HttpError ? e.message : "The terminal could not be started.");
    }
    if (ws.readyState !== ws.OPEN) return;

    const { file, args } = deps.sandbox.shell(attemptId);
    let proc: pty.IPty;
    try {
      proc = pty.spawn(file, args, {
        name: "xterm-256color", cols, rows, encoding: null,
        // The shell runs in the sandbox; the client only needs to find the program.
        env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", DOCKER_HOST: process.env.DOCKER_HOST ?? "" },
      });
    } catch {
      return reject(ws, "The terminal could not be started.");
    }

    const id = nextSession++;
    const started = Date.now();
    const parser = new MarkerParser();
    const castFile = path.join(metaDir(deps.store, attemptId), "terminal", `${started}-${id}.cast`);
    let cast: fs.WriteStream | null = null;
    try {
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
      id, attemptId, ws, proc, shellPid: null, pending: null, closed: false,
      close: async (message: string) => {
        if (session.closed) return;
        session.closed = true;
        sessions.get(attemptId)?.delete(session);
        if (session.pending) {
          await logEvent(deps.store, attemptId, "terminal-cmd", {
            session: id, command: session.pending.command, exitStatus: null, durationMs: Date.now() - session.pending.startedAt,
          });
        }
        try { proc.kill(); } catch { /* already gone */ }
        // Killing the client does not always end the shell inside the sandbox,
        // so end the shell's whole session there too.
        if (session.shellPid) {
          const pid = session.shellPid;
          await deps.sandbox
            .exec(attemptId, ["sh", "-c", `pkill -HUP -s ${pid} 2>/dev/null; sleep 0.3; pkill -KILL -s ${pid} 2>/dev/null; true`], { timeoutMs: 10_000 })
            .catch(() => {});
        }
        cast?.end();
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: "exit", message }));
          ws.close(1000);
        }
      },
    };
    if (!sessions.has(attemptId)) sessions.set(attemptId, new Set());
    sessions.get(attemptId)!.add(session);

    proc.onData((raw) => {
      const { clean, markers } = parser.feed(Buffer.isBuffer(raw) ? raw : Buffer.from(raw as unknown as string, "utf8"));
      for (const mk of markers) {
        if (mk.kind === "P") session.shellPid = clamp(mk.value, 1, 4_194_304, 0) || null;
        else if (mk.kind === "C") session.pending = { command: decodeCommand(mk.value), startedAt: Date.now() };
        else if (mk.kind === "D" && session.pending) {
          const { command, startedAt } = session.pending;
          session.pending = null;
          void logEvent(deps.store, attemptId, "terminal-cmd", {
            session: id, command, exitStatus: clamp(mk.value, 0, 255, 0), durationMs: Date.now() - startedAt,
          });
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "cmd" }));
        }
      }
      if (clean.length) {
        record(clean);
        if (ws.readyState === ws.OPEN) ws.send(clean, { binary: true });
      }
    });
    proc.onExit(() => void session.close("The shell exited."));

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
        proc.write(msg.data);
      }
      else if (msg?.type === "resize") {
        try { proc.resize(clamp(msg.cols, 2, 500, 80), clamp(msg.rows, 2, 300, 24)); } catch { /* shell already gone */ }
      }
    });
    ws.on("close", () => void session.close("Disconnected."));
    ws.on("error", () => void session.close("Disconnected."));
  }

  return {
    async closeAttempt(attemptId: string) {
      await Promise.all([...(sessions.get(attemptId) ?? [])].map((s) => s.close("This attempt has ended, so its terminal is closed.")));
    },
    count: (attemptId: string) => sessions.get(attemptId)?.size ?? 0,
  };
}
