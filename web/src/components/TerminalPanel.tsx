import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import { api, SIGNED_IN_EVENT } from "../api";
import { reconnectDelay } from "./reconnect";
import { ansi, editorColors, type ThemeName } from "../theme/tokens";

function xtermTheme(name: ThemeName) {
  const c = editorColors(name);
  return {
    background: c.surface,
    foreground: c.code,
    cursor: c.accent,
    cursorAccent: c.surface,
    selectionBackground: c.selection,
    ...ansi[name],
  };
}

interface Props {
  attemptId: string;
  /** Whether this terminal is the visible tab. It stays connected while hidden. */
  visible: boolean;
  /** Called when a command finishes in the shell (files may have changed). */
  onCommand: () => void;
  /** Called when the terminal is closed and does not connect again by itself. */
  onClosed: () => void;
  canReconnect: boolean;
  theme: ThemeName;
}

type State = { kind: "connecting"; again?: boolean } | { kind: "open" } | { kind: "closed"; message: string };

export function TerminalPanel({ attemptId, visible, onCommand, onClosed, canReconnect, theme }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const [state, setState] = useState<State>({ kind: "connecting" });
  const [generation, setGeneration] = useState(0); // bump to reconnect
  /** The connection was lost, and it is being made again without anybody asking. */
  const lost = useRef<{ at: number; tries: number } | null>(null);

  // The terminal widget lives as long as the component.
  useEffect(() => {
    const term = new Terminal({
      fontFamily: '"Geist Mono Variable", ui-monospace, Menlo, monospace',
      fontSize: 12.5,
      cursorBlink: true,
      scrollback: 5000,
      theme: xtermTheme(theme),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    termRef.current = term;
    fitRef.current = fit;
    const input = term.onData((data) => {
      const ws = wsRef.current;
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "input", data }));
    });
    const resized = term.onResize(({ cols, rows }) => {
      const ws = wsRef.current;
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "resize", cols, rows }));
    });
    const observer = new ResizeObserver(() => {
      // A hidden panel has no size; fitting it would shrink the terminal to nothing.
      if (host.current && host.current.offsetWidth > 0 && host.current.offsetHeight > 0) fit.fit();
    });
    observer.observe(host.current!);
    return () => {
      observer.disconnect();
      input.dispose();
      resized.dispose();
      term.dispose();
      termRef.current = null;
    };
  }, []);

  // One connection per generation.
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    if (host.current && host.current.offsetWidth > 0) fitRef.current?.fit();
    setState({ kind: "connecting", again: lost.current !== null });
    let retry: number | undefined;
    const ws = new WebSocket(api.terminalUrl(attemptId, term.cols, term.rows));
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;
    let message: string | null = null;
    ws.onopen = () => setState({ kind: "open" });
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") {
        // Only now is there a shell: a connection that opens may still be refused.
        if (lost.current) term.write("\r\n\x1b[2m[Connected again. This is a new shell, and your files are as they were.]\x1b[0m\r\n");
        lost.current = null;
        term.write(new Uint8Array(ev.data as ArrayBuffer));
        return;
      }
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "cmd") onCommandRef.current();
        else if (msg.type === "exit" || msg.type === "error") message = msg.message ?? null;
      } catch {
        /* not a control message */
      }
    };
    ws.onclose = ({ code }) => {
      if (wsRef.current === ws) wsRef.current = null;
      const { at, tries } = lost.current ?? { at: Date.now(), tries: 0 };
      const wait = reconnectDelay(code, tries, Date.now() - at);
      if (wait !== null) {
        lost.current = { at, tries: tries + 1 };
        setState({ kind: "connecting", again: true });
        retry = window.setTimeout(() => setGeneration((g) => g + 1), wait);
        return;
      }
      lost.current = null;
      setState({ kind: "closed", message: message ?? "The terminal was disconnected." });
      onClosedRef.current();
    };
    return () => {
      clearTimeout(retry);
      ws.onclose = null;
      ws.close();
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [attemptId, generation]);

  // A terminal that was closed while nobody was signed in connects again with the new sign-in.
  useEffect(() => {
    const onSignedIn = () => !wsRef.current && setGeneration((g) => g + 1);
    window.addEventListener(SIGNED_IN_EVENT, onSignedIn);
    return () => window.removeEventListener(SIGNED_IN_EVENT, onSignedIn);
  }, []);

  // Switching theme repaints the terminal in place: the session and scrollback stay.
  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = xtermTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (visible) {
      fitRef.current?.fit();
      termRef.current?.focus();
    }
  }, [visible]);

  return (
    <div className="terminal-pane" style={{ display: visible ? "flex" : "none" }}>
      <div className="terminal-host" ref={host} />
      {state.kind === "closed" && (
        <div className="terminal-closed" role="status">
          <span>{state.message}</span>
          {canReconnect && (
            <button className="small" onClick={() => setGeneration((g) => g + 1)}>
              Reconnect
            </button>
          )}
        </div>
      )}
      {state.kind === "connecting" && (
        <div className="terminal-closed" role="status">{state.again ? "The connection was lost. Connecting again…" : "Connecting…"}</div>
      )}
    </div>
  );
}
