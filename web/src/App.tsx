import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, PASTE_MATCH_CHARS, SANDBOX_TIME_UP_EVENT, SIGNED_IN_EVENT, TIME_UP_EVENT, type AssistantStart, type AssistantView, type Attempt, type Health, type Report as ReportData, type RunResult, type TreeNode } from "./api";
import type { Account } from "./components/AccountMenu";
import { AssistantSettings } from "./components/AssistantSettings";
import { BlockingNotice } from "./components/BlockingNotice";
import { BottomPanel } from "./components/BottomPanel";
import { ChallengePicker } from "./components/ChallengePicker";
import { ChatPanel } from "./components/ChatPanel";
import { layoutStyle, Splitter, useLayout } from "./components/Splitter";
import { EditorTabs, type Buffer } from "./components/EditorTabs";
import { ExplainStep } from "./components/ExplainStep";
import { takeTour } from "./components/firstTours";
import { FileTree } from "./components/FileTree";
import { MyRounds } from "./components/MyRounds";
import { Replay } from "./components/Replay";
import { parseRoute, reportHash } from "./components/replayModel";
import { Report } from "./components/Report";
import { whenBack } from "./components/reconnect";
import { Snow, useSnow } from "./components/Snow";
import { TaskPanel } from "./components/TaskPanel";
import { Tour } from "./components/Tour";
import { TopBar } from "./components/TopBar";
import { secondsLeftAt, stageNews } from "./components/rounds";
import { workspaceSteps } from "./components/workspaceTour";
import { monaco } from "./monaco";
import type { ThemeName } from "./theme/tokens";

/**
 * Report a paste for the session log. The server matches the text against the assistant's
 * code blocks and logs only the result, never the text. A paste longer than the matching
 * limit is cut one character past it: enough for the server to see it is too large to
 * match, without uploading all of it. The sizes are always of the whole paste.
 */
function reportPaste(attemptId: string, path: string, text: string) {
  api.reportEvent(attemptId, "paste", {
    path,
    chars: text.length,
    lines: text.split("\n").length,
    text: text.slice(0, PASTE_MATCH_CHARS + 1),
  });
}

/** Replace an open file's editor content without going through React (models outlive tab switches). */
function setModelValue(attemptId: string, path: string, value: string) {
  const model = monaco.editor.getModels().find((m) => m.uri.path === `/${attemptId}/${path}`);
  if (model && model.getValue() !== value) model.setValue(value);
}

interface Props {
  theme: ThemeName;
  onToggleTheme: () => void;
  /** Who plays, in hosted mode. */
  account: Account | null;
}

export function App({ theme, onToggleTheme: toggleTheme, account }: Props) {
  const [health, setHealth] = useState<Health | null>(null);
  // Whether the assistant is replying, for the dot on its tab.
  const [chatStreaming, setChatStreaming] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  // The URL names the attempt and, on the replay screen, the step (components/replayModel.ts).
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const attemptId = route.attemptId;
  const attemptIdRef = useRef(attemptId);
  attemptIdRef.current = attemptId;
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [buffers, setBuffers] = useState<Record<string, Buffer>>({});
  const [notice, setNotice] = useState<string | null>(null);
  /** The `filesRestored` the candidate has read about. */
  const [knowsRestored, setKnowsRestored] = useState<string | null>(null);
  /** The attempt whose full storage the candidate has read about. */
  const [knowsFull, setKnowsFull] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState("");
  const [result, setResult] = useState<RunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  /** The final run is in the results panel already (streamed by Finish, or fetched). */
  const finalRunShown = useRef(false);
  /** Staged rounds: what the last run unlocked, said in a banner until it is dismissed or the tests run again. */
  const [news, setNews] = useState<ReturnType<typeof stageNews>>(null);
  const [showStage, setShowStage] = useState(0);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [report, setReport] = useState<ReportData | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  /** An ended attempt shows its report; this switches to browsing its files. */
  const [browsingFiles, setBrowsingFiles] = useState(false);
  const [explainBusy, setExplainBusy] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [showTestsSignal, setShowTestsSignal] = useState(0);
  /** The assistant settings dialog, and a counter the picker watches to check the key again after a change. */
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The panel sizes the candidate dragged to (Splitter.tsx), remembered on this browser.
  const { layout, set: setPanelSize } = useLayout();
  const snow = useSnow();
  const [touring, setTouring] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(0);
  /** What is selected in the editor, for the chat (the text in a ref, the line count in state for the screen). */
  const selectionRef = useRef("");
  const [selectionLines, setSelectionLines] = useState(0);
  /** A save that was refused because the file changed on disk, waiting for the candidate's choice. */
  const [conflict, setConflict] = useState<{ path: string; message: string } | null>(null);

  // Latest values for callbacks that must not be re-created on every keystroke.
  const buffersRef = useRef(buffers);
  buffersRef.current = buffers;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activePathRef = useRef(activePath);
  activePathRef.current = activePath;

  const onSelection = useCallback((text: string) => {
    selectionRef.current = text;
    setSelectionLines(text ? text.split("\n").length : 0);
  }, []);

  /** The chat's view of the assistant, kept on the attempt so the top bar and the chat agree. */
  const setAssistantView = useCallback((view: AssistantView) => setAttempt((a) => (a ? { ...a, assistant: view } : a)), []);
  const noteUsage = useCallback(
    (u: { messagesLeft: number | null; tokensUsed?: number }) =>
      setAttempt((a) => {
        if (!a || !a.assistant.enabled) return a;
        const tokensUsed = u.tokensUsed ?? a.assistant.tokensUsed;
        return { ...a, assistant: { ...a.assistant, messagesLeft: u.messagesLeft, tokensUsed, capReached: tokensUsed >= a.assistant.tokenCap } };
      }),
    [],
  );
  /** What current-file mode sends with a prompt: the open file as it is in the editor (saved or not) and the selection. */
  const chatContext = useCallback(() => {
    const path = activePathRef.current;
    return path ? { content: buffersRef.current[path]?.current ?? "", selection: selectionRef.current } : null;
  }, []);

  /** Change one file's buffer, if its tab is still open (it may close while a request is in flight). */
  const patchBuffer = useCallback((path: string, patch: Partial<Buffer>) => {
    setBuffers((all) => (all[path] ? { ...all, [path]: { ...all[path], ...patch } } : all));
  }, []);

  // --- health: poll so the blocking notice appears and clears without a reload
  useEffect(() => {
    let stop = false;
    const tick = () =>
      api.health().then(
        (h) => !stop && (setHealth(h), setHealthError(null)),
        // Nobody signed in is not a server that cannot be reached: Root.tsx asks for the sign-in.
        (e) => !stop && e.status !== 401 && setHealthError(e.message),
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
    const onHash = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  /** Goes up when loading the attempt is worth another try. */
  const [again, setAgain] = useState(0);
  useEffect(() => {
    setAttempt(null);
    setTree([]);
    setTabs([]);
    setActivePath(null);
    setBuffers({});
    setOutput("");
    setResult(null);
    finalRunShown.current = false;
    setRunError(null);
    setNotice(null);
    setNews(null);
    setConflict(null);
    setReport(null);
    setReportError(null);
    setBrowsingFiles(false);
    setExplainError(null);
    selectionRef.current = "";
    setSelectionLines(0);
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
  }, [attemptId, again]);

  // When the engine comes back, refresh the attempt (the server restarts its sandbox).
  const engineUp = !!health?.ready && !healthError;
  useEffect(() => {
    if (engineUp && attemptId && attempt?.status === "active") {
      api.attempt(attemptId).then(setAttempt, () => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineUp]);

  // Hosted mode: a round can reach a limit while it is played. The server says so in the attempt.
  const hosted = !!account;
  const lookAgain = useCallback(() => {
    const id = attemptIdRef.current;
    if (hosted && id) api.attempt(id).then((a) => attemptIdRef.current === id && setAttempt(a), () => {});
  }, [hosted]);
  useEffect(() => {
    window.addEventListener(SANDBOX_TIME_UP_EVENT, lookAgain);
    return () => window.removeEventListener(SANDBOX_TIME_UP_EVENT, lookAgain);
  }, [lookAgain]);

  // --- the countdown of a timed round. The server says how many seconds are left; the page
  // counts down from the moment that answer arrived, so a reload shows the right time.
  const [countFrom, setCountFrom] = useState<{ seconds: number; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const serverSeconds = attempt?.status === "active" ? attempt.secondsLeft : null;
  useEffect(() => {
    setCountFrom(serverSeconds === null || serverSeconds === undefined ? null : { seconds: serverSeconds, at: Date.now() });
    setNow(Date.now());
  }, [attempt?.id, serverSeconds]);
  useEffect(() => {
    if (!countFrom) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [countFrom]);
  const liveSeconds = countFrom ? secondsLeftAt(countFrom.seconds, countFrom.at, now) : null;

  // Time ran out: by the countdown, or because the server refused something with "time is up".
  // The server finishes the attempt by itself; ask for the status until it says so, then the
  // finishing view (final run, explain step) takes over.
  const [timeUp, setTimeUp] = useState(false);
  useEffect(() => {
    const onTimeUp = () => setTimeUp(true);
    window.addEventListener(TIME_UP_EVENT, onTimeUp);
    return () => window.removeEventListener(TIME_UP_EVENT, onTimeUp);
  }, []);
  useEffect(() => {
    if (liveSeconds === 0) setTimeUp(true);
  }, [liveSeconds]);
  useEffect(() => {
    if (!timeUp || !attemptId) return;
    if (attempt && attempt.status !== "active") {
      setTimeUp(false);
      setConfirmEnd(false);
      api.tree(attemptId).then(setTree, () => {});
      return;
    }
    const poll = () => api.attempt(attemptId).then(setAttempt, () => {});
    poll();
    const t = setInterval(poll, 1500);
    return () => clearInterval(t);
  }, [timeUp, attemptId, attempt?.status]);

  // While finishing, a final run that a server restart interrupted completes on its own; keep looking.
  const status = attempt?.status;
  const pendingFinal = status === "finishing" && attempt?.finalRunPending && !running;
  useEffect(() => {
    if (!attemptId || !pendingFinal) return;
    const t = setInterval(() => api.attempt(attemptId).then(setAttempt, () => {}), 2000);
    return () => clearInterval(t);
  }, [attemptId, pendingFinal]);

  // A final run this page did not stream (the server finished the round itself, or the page was
  // reloaded) is fetched once it is recorded, so the results panel never keeps an older run.
  const finalRunReady = !running && (status === "ended" || (status === "finishing" && !attempt?.finalRunPending));
  useEffect(() => {
    if (!attemptId || attempt?.id !== attemptId || !finalRunReady || finalRunShown.current) return;
    let stale = false;
    api.finalRun(attemptId).then(
      (run) => {
        if (stale) return;
        finalRunShown.current = true;
        if (!run) return;
        setRunError(null);
        setOutput(run.output);
        setResult(run.result);
        setShowTestsSignal((n) => n + 1);
      },
      () => {}, // the score and the report do not depend on it
    );
    return () => {
      stale = true;
    };
  }, [attemptId, attempt?.id, finalRunReady]);

  // The report exists once the attempt has ended.
  useEffect(() => {
    if (!attemptId || status !== "ended") return;
    let stale = false;
    setReportError(null);
    api.report(attemptId).then(
      (r) => !stale && setReport(r),
      (e: ApiError) => !stale && setReportError(e.message),
    );
    return () => {
      stale = true;
    };
  }, [attemptId, status, again]);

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
  // A replay link to an attempt that has not ended is just the attempt.
  useEffect(() => {
    if (!route.replay || !attempt || attempt.id !== route.attemptId || attempt.status === "ended") return;
    window.history.replaceState(window.history.state, "", reportHash(attempt.id));
    setRoute({ attemptId: attempt.id, replay: null });
  }, [route, attempt]);
  // Opening the replay leaves the file browser, so "Back to report" returns to the report.
  useEffect(() => {
    if (route.replay) setBrowsingFiles(false);
  }, [route]);
  /** Finishing or ended: files are read-only. */
  const frozen = !!attempt && attempt.status !== "active";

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
  const refreshFromDisk = useCallback(async (auto = false) => {
    if (!attemptId) return;
    try {
      setTree(await api.tree(attemptId, auto));
    } catch (e) {
      // 503: the sandbox's files could not be read, so what is shown may be old. Any other
      // failure is an unreachable server, which the health notice covers.
      if (e instanceof ApiError && e.status === 503) setNotice(e.message);
      return;
    }
    for (const path of tabsRef.current) {
      const b = buffersRef.current[path];
      if (!b) continue;
      const isDirty = b.current !== b.saved;
      try {
        const disk = await api.readFile(attemptId, path, auto);
        if (disk.version === b.version) continue;
        if (isDirty) {
          patchBuffer(path, { changedOnDisk: true });
        } else {
          setModelValue(attemptId, path, disk.content);
          patchBuffer(path, { saved: disk.content, current: disk.content, version: disk.version, changedOnDisk: false });
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          if (isDirty) patchBuffer(path, { changedOnDisk: true });
          else dropTab(path); // deleted on disk and nothing unsaved to lose
        }
      }
    }
  }, [attemptId, patchBuffer]);

  // The person of this round signed in again. What is open stays; only what could not be loaded is asked for again.
  useEffect(() => {
    const onSignedIn = () => {
      setNotice(null);
      if (!attempt) return setAgain((n) => n + 1);
      if (attempt.status === "ended") return report ? undefined : setAgain((n) => n + 1);
      api.attempt(attempt.id).then(setAttempt, () => {});
      void refreshFromDisk(true);
    };
    window.addEventListener(SIGNED_IN_EVENT, onSignedIn);
    return () => window.removeEventListener(SIGNED_IN_EVENT, onSignedIn);
  }, [attempt, report, refreshFromDisk]);

  // Refresh shortly after terminal commands (several can finish in a burst) and when the window regains focus.
  const refreshTimer = useRef<number | null>(null);
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => void refreshFromDisk(true), 250);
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
          const { version, storageFull } = await api.writeFile(attemptId, path, content, b.version, force);
          if (storageFull) setAttempt((a) => (a ? { ...a, storageFull } : a));
          patchBuffer(path, { saved: content, version, changedOnDisk: false });
          setNotice(null);
        } catch (e: any) {
          ok = false;
          if (e instanceof ApiError && e.conflict) {
            patchBuffer(path, { changedOnDisk: true });
            setConflict({ path, message: e.message });
          } else {
            setNotice(`Could not save ${path}: ${e.message}`);
          }
        }
      }
      return ok;
    },
    [attemptId, patchBuffer],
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
      patchBuffer(c.path, { saved: disk.content, current: disk.content, version: disk.version, changedOnDisk: false });
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) dropTab(c.path);
      else setNotice(`Could not reload ${c.path}.`);
    }
  };

  const saveActive = useCallback(() => {
    if (activePath && !frozen) void save([activePath]);
  }, [activePath, frozen, save]);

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
    setNews(null);
    try {
      const r = await api.runTests(attemptId, (chunk) => setOutput((o) => o + chunk));
      setResult(r);
      setAttempt((a) => (a ? { ...a, score: r.score, sandbox: "running" } : a));
      if (attempt?.stages) await showStages(stageNews(r, attempt));
      else lookAgain();
    } catch (e: any) {
      setRunError(e.message);
    } finally {
      setRunning(false);
    }
  };

  /**
   * After a run of a staged round: which stages pass now and, when one unlocked, its text and
   * files. Open tabs stay as they are, unsaved edits included (see refreshFromDisk).
   */
  const showStages = async (unlocked: typeof news) => {
    const here = () => attemptIdRef.current === attemptId;
    if (!attemptId || !here()) return;
    try {
      const view = await api.attempt(attemptId);
      if (!here()) return;
      setAttempt(view);
      setNews(unlocked);
      if (unlocked?.stage) await refreshFromDisk();
    } catch (e: any) {
      if (here()) setNotice(`Could not load the stages: ${e.message}`);
    }
  };

  /** Finish: save what is open, then freeze, run the tests one last time and move to the explain step or the report. */
  const finishAttempt = async () => {
    if (!attemptId || running) return;
    setConfirmEnd(false);
    setNews(null);
    setRunError(null);
    setShowTestsSignal((n) => n + 1);
    if (!(await save([...dirty]))) {
      setNotice("The attempt was not finished because a file could not be saved.");
      return;
    }
    setRunning(true);
    setOutput("");
    try {
      const r = await api.finish(attemptId, (chunk) => setOutput((o) => o + chunk));
      finalRunShown.current = true;
      setResult(r);
    } catch (e: any) {
      setRunError(e.message);
    } finally {
      setRunning(false);
    }
    // The server decides what comes next: the explain step, or the report when there is nothing to explain.
    // If it was restarted during the final run, it does that run again by itself.
    try {
      setAttempt(await whenBack(() => api.attempt(attemptId)));
      setTree(await api.tree(attemptId));
    } catch (e: any) {
      setNotice(e.message);
    }
  };

  /** Abandon: end at once, with no final run or explain step. */
  const abandonAttempt = async () => {
    if (!attemptId) return;
    setConfirmEnd(false);
    await save([...dirty]);
    try {
      setAttempt(await api.abandonAttempt(attemptId));
    } catch (e: any) {
      setNotice(e.message);
    }
  };

  const explain = async (body: { answers: Record<string, string> } | { skip: true }) => {
    if (!attemptId) return;
    setExplainBusy(true);
    setExplainError(null);
    try {
      setAttempt(await api.explain(attemptId, body));
    } catch (e: any) {
      setExplainError(e.message);
    } finally {
      setExplainBusy(false);
    }
  };

  const startAttempt = async (challengeId: string, templateId: string, assistant?: Partial<AssistantStart>) => {
    const a = await api.startAttempt(challengeId, templateId, assistant);
    window.location.hash = `#/attempt/${a.id}`;
  };

  /** How many were passed at the end, with what is counted in a staged round. */
  const finalScore = attempt?.score ? `${attempt.score.passed} of ${attempt.score.total}${attempt.stages ? " stages" : ""}` : "no scored run";

  const blocked = !engineUp && (health !== null || healthError !== null);

  // Somebody new is shown around in the first round too (firstTours.ts), once nothing lies over it.
  const canTour = !!account && attempt?.status === "active" && engineUp;
  useEffect(() => {
    if (canTour && takeTour("workspace")) setTouring(true);
  }, [canTour]);

  // The settings dialog is reachable from the picker and from the top bar, so it is made once here.
  const settingsDialog = settingsOpen && (
    <AssistantSettings onClose={() => setSettingsOpen(false)} onChanged={() => setSettingsVersion((n) => n + 1)} />
  );

  if (account && route.rounds) return <MyRounds account={account} theme={theme} onToggleTheme={toggleTheme} />;

  if (!attemptId) {
    return (
      <>
        <ChallengePicker
          disabled={!engineUp}
          ready={health === null && healthError === null ? null : engineUp}
          theme={theme}
          onToggleTheme={toggleTheme}
          account={account}
          onStart={startAttempt}
          settingsVersion={settingsVersion}
          onOpenSettings={() => setSettingsOpen(true)}
        />
        {settingsDialog}
        {blocked && <BlockingNotice health={health} error={healthError} />}
      </>
    );
  }

  if (!attempt) {
    return (
      <>
        {notice ? (
          <div className="empty full">{notice}</div>
        ) : (
          <div className="boot" role="status" aria-label="Loading attempt">
            <span className="skeleton w40" />
            <span className="skeleton w60" />
            <span className="skeleton w50" />
          </div>
        )}
        {blocked && <BlockingNotice health={health} error={healthError} />}
      </>
    );
  }

  return (
    <div className="ide">
      <TopBar
        attempt={attempt}
        secondsLeft={liveSeconds}
        timeUp={timeUp && attempt.status === "active"}
        theme={theme}
        onToggleTheme={toggleTheme}
        snow={{ ...snow, note: snow.note && !touring }}
        onTour={() => setTouring(true)}
        account={account}
        mayLeave={() => dirty.size === 0 || window.confirm("Leave this round? Changes you have not saved are lost.")}
        engineUp={engineUp}
        running={running}
        onRun={runTests}
        onFinish={() => setConfirmEnd(true)}
        onBack={() => (window.location.hash = "")}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      {ended && browsingFiles && (
        <div className="ended-banner">
          This attempt has ended. Final score: {finalScore}. Files are read-only.{" "}
          <button className="small" onClick={() => setBrowsingFiles(false)}>
            Back to the report
          </button>
        </div>
      )}
      {attempt.status === "finishing" && !attempt.finalRunPending && !running && (
        <div className="ended-banner">
          {attempt.timeRanOut ? "Time ran out, so the server finished the attempt. " : "The attempt is finished. "}
          The files are read-only. Explain {attempt.stages ? "how you solved each stage" : "your fixes"} in the panel on the right.
        </div>
      )}
      {attempt.stages && attempt.status === "active" && (
        // The status element is always there, so screen readers hear the text that is put in it.
        <div className={news ? "info-banner stage-news" : undefined}>
          <span role="status">{news?.text}</span>
          {news && (
            <span className="row">
              {news.stage !== null && (
                <button className="small" onClick={() => setShowStage((n) => n + 1)}>
                  Read stage {news.stage}
                </button>
              )}
              <button className="small" onClick={() => setNews(null)}>
                Dismiss
              </button>
            </span>
          )}
        </div>
      )}
      {attempt.filesRestored && !ended && knowsRestored !== attempt.filesRestored && (
        <div className="warn-banner" role="status">
          The sandbox was lost, so your files were restored from the last saved versions. Later changes made in the terminal are gone.{" "}
          <button className="small" onClick={() => setKnowsRestored(attempt.filesRestored ?? null)}>
            Dismiss
          </button>
        </div>
      )}
      {attempt.sandboxTimeUp && (
        <div className="warn-banner" role="status">
          This round has used all of its sandbox time, so the terminal and test runs have stopped. You can still edit files. Finish the round for the final test run and your report.
        </div>
      )}
      {attempt.storageFull && !ended && knowsFull !== attempt.id && (
        <div className="warn-banner" role="status">
          This round has reached its storage limit, so the replay will miss later versions of your files. Your files and your score are not affected.{" "}
          <button className="small" onClick={() => setKnowsFull(attempt.id)}>
            Dismiss
          </button>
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
      {ended && !browsingFiles && route.replay ? (
        // key: another attempt starts a fresh replay.
        <Replay key={attempt.id} attemptId={attempt.id} request={route.replay} theme={theme} />
      ) : ended && !browsingFiles ? (
        reportError ? (
          <div className="error-banner" role="alert">
            {reportError}
          </div>
        ) : report ? (
          <Report report={report} onFiles={() => setBrowsingFiles(true)} onBack={() => (window.location.hash = "")} />
        ) : (
          <div className="report-loading" role="status" aria-label="Preparing your report">
            <span className="skeleton w50" />
            <span className="skeleton w100 tall" />
            <span className="skeleton w100 tall" />
          </div>
        )
      ) : (
      <div className="workarea" style={layoutStyle(layout)}>
        <FileTree
          tree={tree}
          activePath={activePath}
          dirty={dirty}
          readOnly={frozen}
          onOpen={openFile}
          onCreate={createFile}
          onRefresh={() => void refreshFromDisk()}
        />
        {/* The draggable lines between panels: each resizes the panel on one side of it. */}
        <Splitter panel="tree" label="Resize the file tree" side="before" axis="x" value={layout.tree} onChange={(px) => setPanelSize("tree", px)} />
        <div className="center">
          <EditorTabs
            attemptId={attempt.id}
            tabs={tabs}
            activePath={activePath}
            buffers={buffers}
            readOnly={frozen}
            onSelect={setActivePath}
            onClose={closeTab}
            onChange={(path, value) => patchBuffer(path, { current: value })}
            onSave={saveActive}
            onPaste={(path, text) => reportPaste(attempt.id, path, text)}
            onSelection={onSelection}
            theme={theme}
          />
          <Splitter panel="bottom" label="Resize the tests and terminal panel" side="after" axis="y" value={layout.bottom} onChange={(px) => setPanelSize("bottom", px)} />
          <BottomPanel
            attemptId={attempt.id}
            ended={frozen}
            running={running}
            output={output}
            result={result}
            runError={runError}
            showTestsSignal={showTestsSignal}
            onTerminalCommand={scheduleRefresh}
            sandboxTimeUp={!!attempt.sandboxTimeUp}
            onTerminalClosed={lookAgain}
            theme={theme}
          />
        </div>
        <Splitter panel="task" label="Resize the task panel" side="after" axis="x" value={layout.task} onChange={(px) => setPanelSize("task", px)} />
        {attempt.status === "finishing" ? (
          <ExplainStep
            attempt={attempt}
            busy={explainBusy}
            error={explainError}
            onSubmit={(answers) => void explain({ answers })}
            onSkip={() => void explain({ skip: true })}
          />
        ) : (
          <TaskPanel
            attempt={attempt}
            showStage={showStage}
            assistantBusy={chatStreaming}
            assistant={attempt.assistant.enabled && (
          // key: a different attempt starts a fresh chat. It stays mounted on other tabs, so a streaming reply keeps going.
          <ChatPanel
            embedded
            onStreamingChange={setChatStreaming}
            key={attempt.id}
            attemptId={attempt.id}
            active={attempt.status === "active"}
            assistant={attempt.assistant}
            openPath={activePath}
            selectionLines={selectionLines}
            hasTestOutput={result !== null || output !== ""}
            getContext={chatContext}
            onView={setAssistantView}
            onUsage={noteUsage}
            onOpenSettings={() => setSettingsOpen(true)}
          />
            )}
          />
        )}
      </div>
      )}
      {snow.on && !ended && <Snow theme={theme} />}
      {touring && !frozen && <Tour steps={workspaceSteps(attempt)} onClose={() => setTouring(false)} />}
      {settingsDialog}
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
        <div className="blocking" role="dialog" aria-label="Finish attempt">
          <div className="blocking-card">
            <h2>Finish this attempt?</h2>
            <p>
              <strong>Finish</strong> saves your open files, removes the sandbox and terminals, runs the tests one last time (unscored changes
              count), then asks you to explain {attempt.stages ? "the stages you passed" : "your fixes"} and shows your report.
            </p>
            <p>
              <strong>Abandon</strong> ends the attempt now, with no final run and no explanation. The report will say it was abandoned.
            </p>
            <div className="row">
              <button onClick={() => setConfirmEnd(false)}>Keep working</button>
              <button className="danger" onClick={abandonAttempt}>
                Abandon
              </button>
              <button className="primary" onClick={finishAttempt}>
                Finish
              </button>
            </div>
          </div>
        </div>
      )}
      {/* A sandbox that is not ready blocks everything. An unreachable server does not:
          the candidate can keep typing, and saving resumes when it is back. */}
      {blocked && !frozen && !healthError && <BlockingNotice health={health} error={null} />}
    </div>
  );
}
