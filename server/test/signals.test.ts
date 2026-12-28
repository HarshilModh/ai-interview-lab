import { describe, expect, it } from "vitest";
import type { ChallengeFacts, DiffStats } from "../src/grading/facts.js";
import { computeSignals, type SignalRecord } from "../src/grading/signals.js";
import type { LabEvent } from "../src/store/Store.js";

const T0 = Date.parse("2026-01-01T10:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60000).toISOString();

const record: SignalRecord = {
  bugIds: ["a", "b", "c"],
  bugTests: { a: ["ta"], b: ["tb"], c: ["tc"] },
  createdAt: at(0),
};
const facts: ChallengeFacts = {
  timeLimitMin: 60,
  bugs: [
    { id: "a", ticket: "A", category: "k", fix: "fa", tests: ["ta"], files: ["src/a.ts"], patchLines: 2 },
    { id: "b", ticket: "B", category: "k", fix: "fb", tests: ["tb"], files: ["src/b.ts"], patchLines: 4 },
    { id: "c", ticket: "C", category: "k", fix: "fc", tests: ["tc"], files: ["src/c.ts"], patchLines: 6 },
  ],
};
const noDiff: DiffStats = { files: [], changedLines: 0, protectedTouched: [] };

let seq = 0;
const ev = (min: number, type: string, data: Record<string, unknown> = {}): LabEvent => ({ seq: ++seq, ts: at(min), type, data });
const start = () => ev(0, "attempt-start");
const save = (min: number, p = "src/a.ts") => ev(min, "file-save", { path: p, bytes: 10 });
const run = (min: number, passed: string[], extra: Record<string, unknown> = {}) =>
  ev(min, "test-run", {
    status: "scored",
    score: { passed: passed.length, total: 3, regressions: (extra.regressions as string[]) ?? [] },
    tests: ["ta", "tb", "tc", ...((extra.regressions as string[]) ?? [])].map((name) => ({
      name,
      status: passed.includes(name) ? "passed" : "failed",
    })),
    changedFiles: (extra.changedFiles as any) ?? [],
  });
const sig = (events: LabEvent[], diff = noDiff, rec = record) => computeSignals(rec, events, facts, diff);
const reset = () => { seq = 0; };

describe("signals", () => {
  it("records that tests were run before the first change", () => {
    reset();
    const s = sig([start(), run(2, []), save(5), run(8, ["ta"])]);
    expect(s.firstRunBeforeFirstChange).toBe(true);
    expect(s.changesBeforeFirstRun).toBe(0);
    expect(s.firstRun).toEqual({ kind: "test", minutes: 2 });
  });

  it("counts changes before the first run", () => {
    reset();
    const s = sig([start(), save(2, "src/a.ts"), save(3, "src/a.ts"), save(4, "src/b.ts"), run(6, ["ta"])]);
    expect(s.changesBeforeFirstRun).toBe(2); // two distinct files
    expect(s.firstRunBeforeFirstChange).toBe(false);
  });

  it("sees changes made outside the editor through the changed-file list of the first run", () => {
    reset();
    const s = sig([start(), run(5, ["ta"], { changedFiles: [{ path: "src/a.ts" }, { path: "src/b.ts" }] })]);
    expect(s.changesBeforeFirstRun).toBe(2);
  });

  it("counts a terminal command that runs the tests as a run", () => {
    reset();
    const s = sig([start(), ev(1, "terminal-cmd", { command: "npx jest", exitStatus: 1, durationMs: 100 }), save(3), run(5, ["ta"])]);
    expect(s.firstRun).toEqual({ kind: "terminal", minutes: 1 });
    expect(s.firstRunBeforeFirstChange).toBe(true);
    expect(s.terminalCommands).toBe(1);
  });

  it("ignores terminal commands that are not runs", () => {
    reset();
    const s = sig([start(), ev(1, "terminal-cmd", { command: "ls src", exitStatus: 0, durationMs: 5 }), save(3), run(5, ["ta"])]);
    expect(s.firstRun).toEqual({ kind: "test", minutes: 5 });
  });

  it("reports no first run when nothing was run before Finish", () => {
    reset();
    const s = sig([start(), save(5), ev(9, "finish"), run(10, ["ta", "tb"])]);
    expect(s.firstRun).toBeNull();
    expect(s.runs).toBe(0); // the run at Finish is the system's, not the candidate's
  });

  it("counts bugs newly fixed by each run and the time each was fixed", () => {
    reset();
    const s = sig([start(), run(1, []), save(5), run(8, ["ta"]), save(10), save(11), run(12, ["ta", "tb", "tc"])]);
    expect(s.fixedPerRun).toEqual([0, 1, 2]);
    expect(s.maxFixedInOneRun).toBe(2);
    expect(s.fixMinutes).toEqual({ a: 8, b: 12, c: 12 });
    expect(s.fixedBugs).toEqual(["a", "b", "c"]);
  });

  it("counts the run at Finish toward the fixed bugs", () => {
    reset();
    const s = sig([start(), run(1, []), save(5), ev(9, "finish"), run(9.5, ["ta"])]);
    expect(s.fixedBugs).toEqual(["a"]);
    expect(s.fixMinutes.a).toBeLessThanOrEqual(s.totalMinutes);
  });

  it("takes the median number of saves between runs", () => {
    reset();
    const s = sig([start(), save(1), save(2), run(3, []), save(4), save(5), save(6), save(7), save(8), run(9, ["ta"]), run(10, ["ta"])]);
    expect(s.savesBetweenRuns).toBe(2); // 2, 5, 0 -> median 2
    expect(s.runs).toBe(3);
    expect(s.saves).toBe(7);
  });

  it("tracks a regression fixed later and one left at the end", () => {
    reset();
    const later = sig([start(), run(1, ["ta"], { regressions: ["r1"] }), run(3, ["ta"])]);
    expect(later.regressionsIntroduced).toBe(1);
    expect(later.regressionsAtEnd).toBe(0);
    reset();
    const left = sig([start(), run(1, ["ta"], { regressions: ["r1"] }), run(3, ["ta", "tb"], { regressions: ["r1"] })]);
    expect(left.regressionsAtEnd).toBe(1);
  });

  it("compares changed lines with the minimal fix and finds unrelated and protected files", () => {
    reset();
    const diff: DiffStats = {
      files: [
        { path: "src/a.ts", change: "modified", lines: 6 },
        { path: "notes.md", change: "added", lines: 3 },
      ],
      changedLines: 9,
      protectedTouched: ["tests/x.test.ts"],
    };
    const s = sig([start(), run(1, ["ta"])], diff);
    expect(s.changedLines).toBe(9);
    expect(s.minimalFixLines).toBe(2);
    expect(s.unrelatedFiles).toEqual(["notes.md"]);
    expect(s.protectedTouched).toEqual(["tests/x.test.ts"]);
  });

  it("places fixes against the marks of the time limit", () => {
    reset();
    const s = sig([start(), run(10, ["ta"]), run(30, ["ta", "tb"]), run(50, ["ta", "tb", "tc"])]);
    expect(s.marksMinutes).toEqual([20, 40, 60]);
    expect(s.fixedByMark).toEqual([1, 2, 3]);
  });

  it("finds the longest stall, including the gap before Finish", () => {
    reset();
    const s = sig([start(), save(2), save(4), run(5, []), ev(25, "finish"), run(25.5, [])]);
    expect(s.longestStallMinutes).toBe(20);
  });

  it("counts pastes without scoring them", () => {
    reset();
    const s = sig([start(), ev(1, "paste", { path: "a", chars: 100, lines: 3 }), ev(2, "paste", { path: "a", chars: 50, lines: 1 })]);
    expect(s.pastes).toBe(2);
    expect(s.pastedChars).toBe(150);
  });

  it("marks the log incomplete when it does not begin with attempt-start", () => {
    reset();
    expect(sig([ev(0, "migrated"), save(1)]).logComplete).toBe(false);
    reset();
    expect(sig([start(), save(1)]).logComplete).toBe(true);
  });

  it("cannot tell which bugs were fixed from a partial log without test results", () => {
    reset();
    expect(sig([ev(0, "migrated"), save(1)]).fixedKnown).toBe(false);
    reset();
    expect(sig([ev(0, "migrated"), run(1, ["ta"])]).fixedKnown).toBe(true);
    reset();
    expect(sig([start(), save(1)]).fixedKnown).toBe(true); // a complete log with no runs: nothing was fixed
  });

  it("marks per-bug signals unavailable without the test mapping", () => {
    reset();
    const s = sig([start(), run(1, ["ta"])], noDiff, { ...record, bugTests: null });
    expect(s.perBugAvailable).toBe(false);
    expect(s.fixedBugs).toEqual([]);
  });

  it("gives the same result for the same input", () => {
    reset();
    const events = [start(), save(2), run(3, ["ta"]), ev(9, "finish"), run(10, ["ta", "tb"])];
    expect(sig(events)).toEqual(sig([...events]));
  });
});

// ---- assistant signals (assistant-scoring-rules, tasks 1.1 and 1.2)
const prompt = (min: number, text: string, extra: Record<string, unknown> = {}) =>
  ev(min, "prompt", { text, context: "full-repo", openFile: "src/a.ts", selection: false, testOutput: false, ...extra });
const reply = (min: number, promptSeq: number, charged = true, blocks: unknown[] = [{ index: 0, lang: "ts", text: "x" }]) =>
  ev(min, "reply", { promptSeq, text: "ok", blocks, charged });
/** A prompt with its charged reply, as one exchange. */
const ask = (min: number, text: string, extra: Record<string, unknown> = {}) => {
  const p = prompt(min, text, extra);
  return [p, reply(min + 0.5, p.seq)];
};
const paste = (min: number, replySeq: number | null, extra: Record<string, unknown> = {}) =>
  ev(min, "paste", { path: "src/a.ts", source: "browser", chars: 20, lines: 2, match: replySeq === null ? null : { replySeq, block: 0, kind: "exact" }, ...extra });

describe("prompt signals", () => {
  const classify = (text: string, extra: Record<string, unknown> = {}) => {
    reset();
    const s = sig([start(), ...ask(1, text, extra)]);
    expect(s.prompts).toHaveLength(1);
    return s.prompts[0];
  };

  it.each([
    ["Why does src/routes/watchlist.ts return the wrong item?", "file"],
    ["Look at pom.xml please", "file"],
    ["Why does ta fail?", "test"],
    ["What does `removeItem` do?", "identifier"],
    ["Where is userId set?", "identifier"],
    ["Where is user_id set?", "identifier"],
    ["Explain what parse( does here", "identifier"],
    ["Is req.params a string?", "identifier"],
    ["Why do I get a 500 here?", "error"],
    ["Why does GET /api/watchlist/3 fail?", "error"],
    ["I see a TypeError when it runs", "error"],
    ["What is wrong with this?", null],
  ])("classes %j as %s", (text, reason) => {
    expect(classify(text).specific).toBe(reason);
  });

  it("finds a test name seen in a run", () => {
    reset();
    const runEv = ev(1, "test-run", { status: "scored", score: { passed: 0, total: 1, regressions: [] }, tests: [{ name: "returns 404 for a missing item", status: "failed" }] });
    const s = sig([start(), runEv, ...ask(2, "Why does Returns 404 For A Missing Item fail?")]);
    expect(s.prompts[0].specific).toBe("test");
  });

  it("counts an attached selection or test output as specific", () => {
    expect(classify("what is wrong here", { selection: true }).specific).toBe("attachment");
    expect(classify("what is wrong here", { testOutput: true }).specific).toBe("attachment");
  });

  it("does not count the open file alone", () => {
    expect(classify("what is wrong here", { openFile: "src/a.ts" }).specific).toBeNull();
  });

  it.each(["fix all the bugs", "Please solve everything", "resolve the issues", "fix it", "Make the tests pass!", "make it work"])(
    "classes %j as broad",
    (text) => {
      const p = classify(text);
      expect([p.specific, p.broad]).toEqual([null, true]);
    },
  );

  it("never classes a specific prompt as broad", () => {
    const p = classify("fix all the bugs in `cart.ts`");
    expect(p.specific).not.toBeNull();
    expect(p.broad).toBe(false);
  });

  it("counts only prompts whose reply was charged, and never steers", () => {
    reset();
    const refused = prompt(1, "fix all the bugs"); // no reply at all
    const failed = prompt(2, "fix all the bugs");
    const events = [
      start(), refused, failed, reply(2.5, failed.seq, false),
      ...ask(3, "Why does src/a.ts fail?"),
      ev(3.2, "steer", { text: "fix everything", delivered: true, charged: true }),
    ];
    const s = sig(events);
    expect(s.prompts.map((p) => p.specific)).toEqual(["file"]);
    expect([s.specificPrompts, s.broadPrompts]).toEqual([1, 0]);
    expect(s.messagesUsed).toBe(2); // the reply and the charged steer
  });

  it("carries the message budget for the evidence", () => {
    reset();
    expect(sig([start()], noDiff, { ...record, messageBudget: 20 }).messageBudget).toBe(20);
    expect(sig([start()], noDiff, { ...record, messageBudget: null }).messageBudget).toBeNull();
    expect(sig([start()]).messageBudget).toBeUndefined();
  });
});

describe("paste signals", () => {
  const rep = (min: number) => {
    const p = prompt(min, "how?");
    return [p, reply(min + 0.5, p.seq)] as const;
  };

  it("checks a paste followed by a test run", () => {
    reset();
    const [p, r] = rep(1);
    const s = sig([start(), p, r, paste(3.5, r.seq), run(5, ["ta"])]);
    expect(s.aiPastes).toEqual([{ seq: s.aiPastes[0].seq, replySeq: r.seq, checked: true, minutesFromReply: 2 }]);
    expect(s.checkedPastes).toBe(1);
    expect(s.medianMinutesReplyToPaste).toBe(2);
  });

  it("does not check a paste with no run after it", () => {
    reset();
    const [p, r] = rep(1);
    const s = sig([start(), run(1.2, []), p, r, paste(3, r.seq), ev(9, "finish")]);
    expect(s.aiPastes.map((x) => x.checked)).toEqual([false]);
  });

  it("checks only the last of two pastes followed by one run", () => {
    reset();
    const [p, r] = rep(1);
    const s = sig([start(), p, r, paste(2, r.seq), paste(3, r.seq, { chars: 45 }), run(4, ["ta"])]);
    expect(s.aiPastes.map((x) => x.checked)).toEqual([false, true]);
  });

  it("counts the same code pasted again before a run once", () => {
    reset();
    const [p, r] = rep(1);
    const first = paste(2, r.seq);
    const again = paste(2.2, r.seq);
    const s = sig([start(), p, r, first, again, run(4, ["ta"])]);
    expect(s.aiPastes).toEqual([{ seq: again.seq, replySeq: r.seq, checked: true, minutesFromReply: 0.7 }]);
    expect(s.pastes).toBe(2); // the plain count still has both
    // Never run: still one paste, and not checked.
    expect(sig([start(), p, r, first, again]).aiPastes.map((x) => x.checked)).toEqual([false]);
  });

  it("counts a repeat separately after a run, in another file or from another block", () => {
    const checked = (second: (replySeq: number) => LabEvent, between = false) => {
      reset();
      const [p, r] = rep(1);
      const events = [start(), p, r, paste(2, r.seq), ...(between ? [run(2.5, ["ta"])] : []), second(r.seq), run(4, ["ta"])];
      return sig(events).aiPastes.map((x) => x.checked);
    };
    expect(checked((seq) => paste(3, seq), true)).toEqual([true, true]);
    expect(checked((seq) => paste(3, seq, { path: "src/b.ts" }))).toEqual([false, true]);
    expect(checked((seq) => paste(3, seq, { match: { replySeq: seq, block: 1, kind: "exact" } }))).toEqual([false, true]);
  });

  it("counts a terminal test command as a check", () => {
    reset();
    const [p, r] = rep(1);
    const s = sig([start(), p, r, paste(2, r.seq), ev(3, "terminal-cmd", { command: "npm test", exitStatus: 1, durationMs: 50 })]);
    expect(s.checkedPastes).toBe(1);
  });

  it("does not count the run after Finish", () => {
    reset();
    const [p, r] = rep(1);
    const s = sig([start(), p, r, paste(2, r.seq), ev(5, "finish"), run(6, ["ta"])]);
    expect(s.checkedPastes).toBe(0);
    expect(s.aiPastes).toHaveLength(1);
  });

  it("ignores unmatched and too-large pastes", () => {
    reset();
    const s = sig([start(), paste(2, null), paste(3, null, { match: undefined, tooLargeToMatch: true }), run(4, [])]);
    expect(s.aiPastes).toEqual([]);
    expect(s.pastes).toBe(2);
    expect(s.medianMinutesReplyToPaste).toBeNull();
  });
});

describe("which terminal commands count as a run", () => {
  const firstRun = (command: string, runtime?: "node" | "python" | "java") => {
    reset();
    const events = [start(), ev(1, "terminal-cmd", { command }), save(3), run(5, ["ta"])];
    return computeSignals(record, events, { ...facts, runtime }, noDiff);
  };

  it.each([
    "pytest", "pytest tests/test_waitlist.py -k first", "/opt/venv/bin/pytest -x", "python -m pytest", "python3 -u -m pytest -q",
    "cd /workspace && pytest", "DEBUG=1 time pytest", "timeout 20 pytest", "python manage.py serve", "python manage.py runserver 8080 &",
    "./manage.py test", "python manage.py shell -c 'print(1)'", "python -c 'import bookings'", "python scratch/repro.py", "python - <<EOF",
    "curl -s localhost:8080/events", "python manage.py serve & sleep 2; curl localhost:8080/events", "for i in 1 2; do curl localhost:8080/events; done",
  ])("on a Python challenge, counts: %s", (command) => {
    const s = firstRun(command, "python");
    expect(s.firstRun).toEqual({ kind: "terminal", minutes: 1 });
    expect(s.firstRunBeforeFirstChange).toBe(true);
  });

  it.each([
    "ls", "cat pytest.ini", "vim tests/test_events.py", "grep -rn pytest .", "pip show pytest", "which pytest", "python --version",
    "python manage.py check", "python manage.py makemigrations --check", "python -m compileall .", "python -m py_compile bookings/clock.py", "npm test",
  ])("on a Python challenge, does not count: %s", (command) => {
    const s = firstRun(command, "python");
    expect(s.firstRun).toEqual({ kind: "test", minutes: 5 });
    expect(s.firstRunBeforeFirstChange).toBe(false);
  });

  it.each([
    "mvn test", "mvn -q test", "mvn clean test", "mvn -Dtest=ItemsTest test", "mvn test -Dtest=ItemsTest#addsAMovie", "mvn verify", "mvn package",
    "mvn install", "mvn spring-boot:run", "mvn -q spring-boot:run &", "mvn -DskipTests spring-boot:run", "mvn -DskipTests=false test",
    "cd /workspace && mvn test", "MAVEN_OPTS=-Xmx512m time mvn test", "mvn compile && mvn test", "mvn compile; curl localhost:8080/movies",
    "java -jar target/service-1.0.0.jar", "java -Dserver.port=9000 -jar target/service-1.0.0.jar", "curl -s localhost:8080/movies",
  ])("on a Java challenge, counts: %s", (command) => {
    const s = firstRun(command, "java");
    expect(s.firstRun).toEqual({ kind: "terminal", minutes: 1 });
    expect(s.firstRunBeforeFirstChange).toBe(true);
  });

  it.each([
    "ls", "mvn compile", "mvn test-compile", "mvn -v", "mvn --version", "mvn dependency:tree", "mvn clean", "mvn package -DskipTests", "mvn -DskipTests install",
    "mvn package -Dmaven.test.skip=true", "mvn help:describe -Dcmd=test", "java -version", "java --version", "cat pom.xml", "grep -rn 'mvn test' README.md",
    "which mvn", "pytest", "npm test",
  ])("on a Java challenge, does not count: %s", (command) => {
    const s = firstRun(command, "java");
    expect(s.firstRun).toEqual({ kind: "test", minutes: 5 });
    expect(s.firstRunBeforeFirstChange).toBe(false);
  });

  it("on a Node challenge the commands are the same as before, and Python's and Java's do not count", () => {
    for (const runtime of ["node", undefined] as const) {
      for (const c of ["npm test", "npx jest tests/a.test.ts", "npm run dev", "curl localhost:3000", "node x.js"]) {
        expect(firstRun(c, runtime).firstRun?.kind, c).toBe("terminal");
      }
      for (const c of ["pytest", "python manage.py serve", "mvn test", "ls node_modules"]) expect(firstRun(c, runtime).firstRun?.kind, c).toBe("test");
    }
  });

  it("a Python command after a paste of assistant code counts as checking it", () => {
    const pasted = (runtime: "node" | "python") => {
      reset();
      const reply = ev(1, "reply", { promptSeq: 1, text: "ok", charged: true });
      const events = [start(), reply, ev(2, "paste", { path: "a.py", chars: 9, match: { replySeq: reply.seq, block: 0, kind: "exact" } }), ev(3, "terminal-cmd", { command: "pytest -q" })];
      return computeSignals(record, events, { ...facts, runtime }, noDiff).checkedPastes;
    };
    expect(pasted("python")).toBe(1);
    expect(pasted("node")).toBe(0);
  });
});
