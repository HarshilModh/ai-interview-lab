import { useState } from "react";
import type { RunResult } from "../api";
import { CloseIcon, PlusIcon } from "./Icons";
import { TerminalPanel } from "./TerminalPanel";
import { TestsPanel } from "./TestsPanel";
import type { ThemeName } from "../theme/tokens";

interface Props {
  attemptId: string;
  ended: boolean;
  running: boolean;
  output: string;
  result: RunResult | null;
  runError: string | null;
  /** Bumped by the parent to bring the Tests tab forward (a run started). */
  showTestsSignal: number;
  onTerminalCommand: () => void;
  /** Hosted mode: the round has used all of its sandbox time, so no terminal can be opened. */
  sandboxTimeUp: boolean;
  /** A terminal has closed for good, not by the person. */
  onTerminalClosed: () => void;
  theme: ThemeName;
}

// A candidate can open up to two terminals; these are their ids.
const TERMINAL_IDS = [1, 2];

export function BottomPanel(props: Props) {
  const { attemptId, ended, showTestsSignal, onTerminalCommand, sandboxTimeUp, onTerminalClosed, theme } = props;
  const [tab, setTab] = useState<"tests" | number>("tests");
  const [terminals, setTerminals] = useState<number[]>([]); // ids of opened terminals
  const [seenSignal, setSeenSignal] = useState(showTestsSignal);
  if (seenSignal !== showTestsSignal) {
    setSeenSignal(showTestsSignal);
    setTab("tests");
  }

  const openTerminal = (id: number) => {
    setTerminals((t) => (t.includes(id) ? t : [...t, id]));
    setTab(id);
  };
  const closeTerminal = (id: number) => {
    setTerminals((t) => t.filter((x) => x !== id));
    setTab("tests");
  };
  /** No terminal to show. Ones that were open keep what was printed in them when the sandbox time is used up. */
  const none = ended || (sandboxTimeUp && terminals.length === 0);
  const nextId = TERMINAL_IDS.find((n) => !terminals.includes(n)); // undefined once both are open

  return (
    <section className="bottom" data-tour="output">
      <div className="bottom-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "tests"} className={tab === "tests" ? "on" : ""} onClick={() => setTab("tests")}>
          Tests
        </button>
        {none ? (
          <button role="tab" aria-selected={tab === 1} className={tab === 1 ? "on" : ""} onClick={() => setTab(1)}>
            Terminal
          </button>
        ) : (
          <>
            {terminals.length === 0 && (
              <button role="tab" aria-selected={false} onClick={() => openTerminal(1)}>
                Terminal
              </button>
            )}
            {terminals.map((id) => (
              <span key={id} className={`bottom-tab ${tab === id ? "on" : ""}`}>
                <button role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                  Terminal {id}
                </button>
                <button className="tab-close" aria-label={`Close terminal ${id}`} onClick={() => closeTerminal(id)}>
                  <CloseIcon />
                </button>
              </span>
            ))}
            {terminals.length > 0 && nextId && !sandboxTimeUp && (
              <button className="add" aria-label="Open another terminal" title="Open another terminal" onClick={() => openTerminal(nextId)}>
                <PlusIcon />
              </button>
            )}
          </>
        )}
      </div>
      <div className="bottom-body">
        <div className="bottom-pane" style={{ display: tab === "tests" ? "flex" : "none" }}>
          <TestsPanel running={props.running} output={props.output} result={props.result} error={props.runError} />
        </div>
        {none ? (
          tab !== "tests" && <div className="empty">{ended ? "The terminal is closed because this attempt has ended." : "This round has used all of its sandbox time, so there is no terminal."}</div>
        ) : (
          // Terminals stay mounted while hidden so their sessions and scrollback survive tab switches.
          terminals.map((id) => <TerminalPanel key={id} attemptId={attemptId} visible={tab === id} onCommand={onTerminalCommand} onClosed={onTerminalClosed} canReconnect={!sandboxTimeUp} theme={theme} />)
        )}
      </div>
    </section>
  );
}
