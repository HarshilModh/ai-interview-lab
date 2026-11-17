import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type Attempt, type Health, type RunResult, type TreeNode } from "./api";
import { BlockingNotice } from "./components/BlockingNotice";
import { BottomPanel } from "./components/BottomPanel";
import { ChallengePicker } from "./components/ChallengePicker";
import { EditorTabs, type Buffer } from "./components/EditorTabs";
import { FileTree } from "./components/FileTree";
import { TaskPanel } from "./components/TaskPanel";
import { TopBar } from "./components/TopBar";
import { monaco } from "./monaco";
import { useTheme } from "./theme/theme";

const attemptIdFromHash = () => /^#\/attempt\/([a-z0-9]+)$/.exec(window.location.hash)?.[1] ?? null;

/** Replace an open file's editor content without going through React (models outlive tab switches). */
function setModelValue(attemptId: string, path: string, value: string) {
  const model = monaco.editor.getModels().find((m) => m.uri.path === `/${attemptId}/${path}`);
  if (model && model.getValue() !== value) model.setValue(value);
}

export function App() {
  const { theme, toggle: toggleTheme } = useTheme();
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(attemptIdFromHash);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [buffers, setBuffers] = useState<Record<string, Buffer>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState("");
  const [result, setResult] = useState<RunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [showTestsSignal, setShowTestsSignal] = useState(0);
  /** A save that was refused because the file changed on disk, waiting for the candidate's choice. */
  const [conflict, setConflict] = useState<{ path: string; message: string } | null>(null);

  // Latest values for callbacks that must not be re-created on every keystroke.
  const buffersRef = useRef(buffers);
  buffersRef.current = buffers;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  // --- health: poll so the blocking notice appears and clears without a reload
  useEffect(() => {
    let stop = false;
    const tick = () =>
      api.health().then(
        (h) => !stop && (setHealth(h), setHealthError(null)),
        (e) => !stop && setHealthError(e.message),
      );
    tick();
    const t = setInterval(tick, 4000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  // --- routing: the attempt id lives in the URL hash so a reload resumes it
  useEffect(() => {
    const onHash = () => setAttemptId(attemptIdFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    setAttempt(null);
    setTree([]);
    setTabs([]);
    setActivePath(null);
    setBuffers({});
    setOutput("");
    setResult(null);
    setRunError(null);
    setNotice(null);
    setConflict(null);
    if (!attemptId) return;
    let stale = false;
    Promise.all([api.attempt(attemptId), api.tree(attemptId)]).then(
      ([a, t]) => {
        if (stale) return;
        setAttempt(a);
        setTree(t);
      },
      (e: ApiError) => {
        if (stale) return;
        if (e.status === 404) window.location.hash = "";
        else setNotice(e.message);
      },
    );
    return () => {
      stale = true;
    };
  }, [attemptId]);

  // When the engine comes back, refresh the attempt (the server restarts its sandbox).
  const engineUp = !!health?.ready && !healthError;
  useEffect(() => {
    if (engineUp && attemptId && attempt?.status === "active") {
      api.attempt(attemptId).then(setAttempt, () => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineUp]);

  const dirty = useMemo(
    () => new Set(Object.entries(buffers).filter(([, b]) => b.current !== b.saved).map(([p]) => p)),
    [buffers],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.size > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const ended = attempt?.status === "ended";

  const openFile = useCallback(
    async (path: string) => {
      if (!attemptId) return;
      if (!buffersRef.current[path]) {
        try {
          const { content, version } = await api.readFile(attemptId, path);
          setBuffers((b) => ({ ...b, [path]: { saved: content, current: content, version } }));
          api.reportEvent(attemptId, "file-open", { path });
        } catch (e: any) {
          setNotice(`Could not open ${path}: ${e.message}`);
          return;
        }
      }
      setTabs((t) => (t.includes(path) ? t : [...t, path]));
      setActivePath(path);
    },
    [attemptId],
  );

  const dropTab = (path: string) => {
    setTabs((t) => {
      const next = t.filter((p) => p !== path);
      setActivePath((a) => (a === path ? (next[next.length - 1] ?? null) : a));
      return next;
    });
    setBuffers(({ [path]: _gone, ...rest }) => rest);
  };

  const closeTab = (path: string) => {
    const b = buffers[path];
    if (b && b.current !== b.saved && !window.confirm(`Discard unsaved changes to ${path}?`)) return;
    dropTab(path);
  };

  /**
   * Files can change outside the editor (the terminal, mostly). Re-read the tree
   * and every open file: a tab without unsaved edits takes the new content, a tab
   * with unsaved edits is only marked, and the choice is made when it is saved.
   */
  const refreshFromDisk = useCallback(async () => {
    if (!attemptId) return;
    try {
      setTree(await api.tree(attemptId));
    } catch {
      return; // server unreachable: the health notice covers it
    }
    for (const path of tabsRef.current) {
      const b = buffersRef.current[path];
      if (!b) continue;
      const isDirty = b.current !== b.saved;
      try {
        const disk = await api.readFile(attemptId, path);
        if (disk.version === b.version) continue;
        if (isDirty) {
          setBuffers((all) => (all[path] ? { ...all, [path]: { ...all[path], changedOnDisk: true } } : all));
        } else {
          setModelValue(attemptId, path, disk.content);
          setBuffers((all) => (all[path] ? { ...all, [path]: { saved: disk.content, current: disk.content, version: disk.version } } : all));
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          if (isDirty) setBuffers((all) => (all[path] ? { ...all, [path]: { ...all[path], changedOnDisk: true } } : all));
          else dropTab(path); // deleted on disk and nothing unsaved to lose
        }
      }
    }
  }, [attemptId]);

  // Refresh shortly after terminal commands (several can finish in a burst) and when the window regains focus.
  const refreshTimer = useRef<number | null>(null);
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => void refreshFromDisk(), 250);
  }, [refreshFromDisk]);
  useEffect(() => {
    window.addEventListener("focus", scheduleRefresh);
    return () => window.removeEventListener("focus", scheduleRefresh);
  }, [scheduleRefresh]);

  /** Save the given files. Returns true when all were saved. */
  const save = useCallback(
    async (paths: string[], force = false): Promise<boolean> => {
      if (!attemptId) return false;
      let ok = true;
      for (const path of paths) {
        const b = buffersRef.current[path];
        if (!b || (b.current === b.saved && !force)) continue;
        const content = b.current;
        try {
          const { version } = await api.writeFile(attemptId, path, content, b.version, force);
          setBuffers((all) => (all[path] ? { ...all, [path]: { ...all[path], saved: content, version, changedOnDisk: false } } : all));
          setNotice(null);
        } catch (e: any) {
          ok = false;
          if (e instanceof ApiError && e.conflict) {
            setBuffers((all) => (all[path] ? { ...all, [path]: { ...all[path], changedOnDisk: true } } : all));
            setConflict({ path, message: e.message });
          } else {
            setNotice(`Could not save ${path}: ${e.message}`);
          }
        }
      }
      return ok;
    },
    [attemptId],
  );

  const resolveConflict = async (choice: "overwrite" | "reload" | "cancel") => {
    const c = conflict;
    setConflict(null);
    if (!c || !attemptId || choice === "cancel") return;
    if (choice === "overwrite") {
      await save([c.path], true);
      return;
    }
    try {
      const disk = await api.readFile(attemptId, c.path);
      setModelValue(attemptId, c.path, disk.content);
      setBuffers((all) => (all[c.path] ? { ...all, [c.path]: { saved: disk.content, current: disk.content, version: disk.version } } : all));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) dropTab(c.path);
      else setNotice(`Could not reload ${c.path}.`);
    }
  };

  const saveActive = useCallback(() => {
    if (activePath && !ended) void save([activePath]);
  }, [activePath, ended, save]);

  // Ctrl/Cmd+S outside the editor too, and never the browser's "save page".
  // Not while typing in the terminal, where Ctrl+S belongs to the shell.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        if (e.ctrlKey && !e.metaKey && (e.target as HTMLElement | null)?.closest?.(".terminal-pane")) return;
        e.preventDefault();
        saveActive();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveActive]);

  const createFile = async (path: string) => {
    if (!attemptId) return;
    const clean = path.replace(/^\.\//, "");
    try {
      await api.writeFile(attemptId, clean, "", null);
    } catch (e) {
      if (e instanceof ApiError && e.conflict) throw new Error("A file with that name already exists.");
      throw e;
    }
    setTree(await api.tree(attemptId));
    await openFile(clean);
  };

  const runTests = async () => {
    if (!attemptId || running) return;
    setRunError(null);
    setShowTestsSignal((n) => n + 1);
    if (!(await save([...dirty]))) {
      setRunError("Tests were not run because a file could not be saved.");
      return;
    }
    setRunning(true);
    setOutput("");
    try {
      const r = await api.runTests(attemptId, (chunk) => setOutput((o) => o + chunk));
      setResult(r);
      setAttempt((a) => (a ? { ...a, score: r.score, sandbox: "running" } : a));
    } catch (e: any) {
      setRunError(e.message);
    } finally {
      setRunning(false);
    }
  };

  const endAttempt = async () => {
    if (!attemptId) return;
    setConfirmEnd(false);
    await save([...dirty]);
    try {
      setAttempt(await api.endAttempt(attemptId));
    } catch (e: any) {
      setNotice(e.message);
    }
  };

  const startAttempt = async (challengeId: string) => {
    const a = await api.startAttempt(challengeId);
    window.location.hash = `#/attempt/${a.id}`;
  };

  const blocked = !engineUp && (health !== null || healthError !== null);

  if (!attemptId) {
    return (
      <>
        <ChallengePicker disabled={!engineUp} theme={theme} onToggleTheme={toggleTheme} onStart={startAttempt} />
        {blocked && <BlockingNotice health={health} error={healthError} />}
      </>
    );
  }

  if (!attempt) {
    return (
      <>
        <div className="empty full">{notice ?? "Loading attempt…"}</div>
        {blocked && <BlockingNotice health={health} error={healthError} />}
      </>
    );
  }

  return (
    <div className="ide">
      <TopBar
        attempt={attempt}
        theme={theme}
        onToggleTheme={toggleTheme}
        engineUp={engineUp}
        running={running}
        onRun={runTests}
        onEnd={() => setConfirmEnd(true)}
        onBack={() => (window.location.hash = "")}
      />
      {ended && (
        <div className="ended-banner">
          This attempt has ended. Final score: {attempt.score ? `${attempt.score.passed} of ${attempt.score.total}` : "no scored run"}. Files are
          read-only.
        </div>
      )}
      {healthError && !ended && (
        <div className="warn-banner" role="status">
          {healthError} Your edits stay in the editor; saving and tests will work again when the server is back.
        </div>
      )}
      {notice && (
        <div className="error-banner" role="alert">
          {notice}
          <button className="small" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      <div className="workarea">
        <FileTree
          tree={tree}
          activePath={activePath}
          dirty={dirty}
          readOnly={!!ended}
          onOpen={openFile}
          onCreate={createFile}
          onRefresh={() => void refreshFromDisk()}
        />
        <div className="center">
          <EditorTabs
            attemptId={attempt.id}
            tabs={tabs}
            activePath={activePath}
            buffers={buffers}
            readOnly={!!ended}
            onSelect={setActivePath}
            onClose={closeTab}
            onChange={(path, value) => setBuffers((b) => (b[path] ? { ...b, [path]: { ...b[path], current: value } } : b))}
            onSave={saveActive}
            onPaste={(path, chars, lines) => api.reportEvent(attempt.id, "paste", { path, chars, lines })}
            theme={theme}
          />
          <BottomPanel
            attemptId={attempt.id}
            ended={!!ended}
            running={running}
            output={output}
            result={result}
            runError={runError}
            showTestsSignal={showTestsSignal}
            onTerminalCommand={scheduleRefresh}
            theme={theme}
          />
        </div>
        <TaskPanel attempt={attempt} />
      </div>
      {conflict && (
        <div className="blocking" role="dialog" aria-label="File changed on disk">
          <div className="blocking-card">
            <h2>{conflict.path} changed on disk</h2>
            <p>
              The file was changed outside the editor, probably from the terminal, after you opened it. Your unsaved edits are still in the
              editor.
            </p>
            <div className="row">
              <button onClick={() => void resolveConflict("cancel")}>Cancel</button>
              <button onClick={() => void resolveConflict("reload")}>Reload from disk</button>
              <button className="danger" onClick={() => void resolveConflict("overwrite")}>
                Overwrite with my edits
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmEnd && (
        <div className="blocking" role="dialog" aria-label="End attempt">
          <div className="blocking-card">
            <h2>End this attempt?</h2>
            <p>The sandbox and its terminals are removed and the files become read-only. Your score stays as it is now; run the tests first if you have unscored changes.</p>
            <div className="row">
              <button onClick={() => setConfirmEnd(false)}>Keep working</button>
              <button className="danger" onClick={endAttempt}>
                End attempt
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Docker down or setup missing blocks everything. An unreachable server does not:
          the candidate can keep typing, and saving resumes when it is back. */}
      {blocked && !ended && !healthError && <BlockingNotice health={health} error={null} />}
    </div>
  );
}
