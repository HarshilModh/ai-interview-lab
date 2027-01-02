import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Attempt, Report as ReportData, ReportStage } from "../api";
import { ExplainStep } from "./ExplainStep";
import { Report } from "./Report";
import { Rubric } from "./Rubric";
import { TaskPanel } from "./TaskPanel";
import { TopBar } from "./TopBar";

/** Staged rounds on screen: the task panel, top bar, rubric, explain step and report (change staged-maze-solver, 5.2 and 5.3). */

const none = () => {};
const html = (el: ReactElement) => renderToStaticMarkup(el);
/** What is read, without the markup. */
const text = (el: ReactElement) => html(el).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

const stage = (number: number, passed: boolean) => ({
  number, title: `Title ${number}`, task: `# Stage ${number}: Title ${number}\n\nText of stage ${number}.\n- rule ${number}\n`, passed,
});
const attempt = (unlocked: boolean[] = [true, true, false], over: Partial<Attempt> = {}): Attempt => ({
  id: "abc12", challengeId: "maze", title: "Maze", stack: "Python + pytest", stackName: "Python", status: "active", sandbox: "running",
  score: { passed: unlocked.filter(Boolean).length, total: 5, regressions: [] }, bugCount: 0, task: "# About\n\nThe repository.", tickets: [],
  stages: { total: 5, unlocked: unlocked.map((p, i) => stage(i + 1, p)) },
  timeLimitMin: 45, secondsLeft: 2000, template: { id: "staged-build", name: "Staged build" }, outcome: null, fixedTickets: null,
  finalRunPending: false, assistant: { enabled: false, offReason: null }, ...over,
});
const bugfix = (over: Partial<Attempt> = {}) => attempt([], {
  stages: null, bugCount: 6, score: null, tickets: [{ id: "T1", text: "It breaks" }, { id: "T2", text: "It is slow" }], ...over,
});
const topBar = (a: Attempt) => createElement(TopBar, {
  attempt: a, secondsLeft: null, timeUp: false, engineUp: true, running: false, theme: "dark",
  onToggleTheme: none, snow: { on: false, note: false, toggle: none, noteDone: none }, onTour: none, onRun: none, onFinish: none, onBack: none, onOpenSettings: none,
});
const explain = (a: Attempt) => createElement(ExplainStep, { attempt: { ...a, status: "finishing" }, busy: false, error: null, onSubmit: none, onSkip: none });

/** Words of a bug-fix round, which a staged round must not use. */
const BUG_WORDS = /\bbugs?\b|\btickets?\b|\bfix(es|ed)? (you|no|more)\b|\bminimal fix\b/i;

describe("the top bar", () => {
  it("names the tech stack", () => {
    expect(text(topBar(bugfix({ stack: "Django + pytest", stackName: "Django" })))).toMatch(/Maze Django /);
    expect(text(topBar(bugfix({ stack: "Django + pytest", stackName: null })))).toContain("Django + pytest");
  });
  it("has the snow switch while the round is open, and not after it ended", () => {
    expect(html(topBar(bugfix()))).toContain('aria-label="Snow"');
    expect(html(topBar(bugfix({ status: "ended" })))).not.toContain('aria-label="Snow"');
  });
  it("offers the tour only while the round can be worked on", () => {
    expect(html(topBar(bugfix()))).toContain('aria-label="Show me around"');
    for (const status of ["finishing", "ended"] as const) expect(html(topBar(bugfix({ status })))).not.toContain('aria-label="Show me around"');
  });
});

describe("the task panel of a staged round", () => {
  const markup = html(createElement(TaskPanel, { attempt: attempt() }));
  const read = text(createElement(TaskPanel, { attempt: attempt() }));

  it("shows the current stage's text first, open", () => {
    expect(read.indexOf("Text of stage 3")).toBeLessThan(read.indexOf("45 min"));
    expect(read.indexOf("Text of stage 3")).toBeLessThan(read.indexOf("Text of stage 1"));
    expect(markup.slice(0, markup.indexOf("Text of stage 3"))).not.toContain("<details");
    expect(markup).toContain('aria-label="Stage 3 of 5"');
    expect(read).toContain("The repository.");
  });

  it("keeps earlier stages closed but readable, marked passed or failing", () => {
    const parts = markup.split("<details>").slice(1);
    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatch(/<summary.*Title 1.*Passed.*<\/summary>.*Text of stage 1/s);
    const broken = html(createElement(TaskPanel, { attempt: attempt([true, false, false]) })).split("<details>");
    expect(broken[1]).toContain(">Passed<");
    expect(broken[2]).toContain(">Failing<");
  });

  it("shows two locked stages by number only", () => {
    expect(read.match(/\d Locked/g)).toEqual(["4 Locked", "5 Locked"]);
    expect(read).toContain("The next stage unlocks when a test run passes every stage so far.");
  });

  it("says when the last stage is reached and when all of them pass", () => {
    expect(text(createElement(TaskPanel, { attempt: attempt([true, true, true, true, false]) }))).toContain("This is the last stage.");
    const done = text(createElement(TaskPanel, { attempt: attempt([true, true, true, true, true]) }));
    expect(done).toContain("All 5 stages pass.");
    expect(done).not.toMatch(/Locked|Current/);
  });

  it("a bug-fix round still has its tickets and no stages", () => {
    const old = text(createElement(TaskPanel, { attempt: bugfix() }));
    expect(old).toContain("Tickets 2 T1 It breaks T2 It is slow");
    expect(old).not.toMatch(/stage/i);
  });
});

describe("staged wording", () => {
  it("the live score counts stages", () => {
    expect(text(topBar(attempt()))).toContain("Score 2 of 5 stages");
    expect(html(topBar(attempt()))).toContain('aria-label="2 of 5 stages passed"');
    expect(text(topBar(attempt([false], { score: null })))).toContain("– of 5 stages");
    expect(html(topBar(bugfix({ score: { passed: 2, total: 6, regressions: [] } })))).toMatch(/aria-label="2 of 6 fixed">2 \/ 6</);
    expect(text(topBar(bugfix()))).toContain("– / 6");
  });

  it("the rubric has the staged rules, with marks worked out from the stages", () => {
    const rubric = text(createElement(Rubric, { attempt: attempt() }));
    expect(rubric).toContain("2 of 5 stages passed by 15 min and 4 by 30 min.");
    expect(rubric).toContain("Not scored: the round itself sets the order of work, one stage at a time.");
    expect(text(createElement(Rubric, { attempt: bugfix({ timeLimitMin: 60 }) }))).toContain("2 of 6 fixed by 20 min and 4 by 40 min.");
  });

  it("the explain step asks about the passed stages and no others", () => {
    const markup = html(explain(attempt()));
    expect([...markup.matchAll(/<textarea id="explain-(\w+)"/g)].map((m) => m[1])).toEqual(["S1", "S2"]);
    expect(text(explain(attempt()))).toContain("Final score: 2 of 5 stages");
    expect([...html(explain(bugfix({ fixedTickets: ["T2"] }))).matchAll(/<textarea id="explain-(\w+)"/g)].map((m) => m[1])).toEqual(["T2"]);
  });

  it("never mentions bugs or tickets", () => {
    const a = attempt();
    for (const el of [createElement(TaskPanel, { attempt: a }), topBar(a), createElement(Rubric, { attempt: a }), explain(a), reportOf(stages)]) {
      expect(text(el)).not.toMatch(BUG_WORDS);
    }
    expect(text(createElement(Rubric, { attempt: bugfix() }))).toMatch(BUG_WORDS);
  });
});

const stages: ReportStage[] = [
  { number: 1, status: "passed", title: "Title 1", task: "# Stage 1\n\nText of stage 1.", approach: "Walk back.", explanation: "I walked back." },
  { number: 2, status: "not passed", title: "Title 2", task: "# Stage 2\n\nText of stage 2.", approach: "Search wide.", explanation: null },
  { number: 3, status: "not reached" },
];
function reportOf(list: ReportStage[] | undefined, over: Partial<ReportData> = {}) {
  const report: ReportData = {
    rulesVersion: 4, generatedAt: "2026-01-01T00:00:00.000Z", attemptId: "abc12", challenge: { id: "maze", title: "Maze" }, outcome: "finished",
    finalScore: { passed: 1, total: 3, regressions: [] }, finalRun: null, band: "borderline", bandRule: "r", areas: [], tickets: [],
    ...(list ? { stages: list } : {}), suggestions: [], explanations: { status: "submitted", answered: 1 }, notes: [], ...over,
  };
  return createElement(Report, { report, onFiles: none, onBack: none });
}

describe("the report of a staged round", () => {
  it("lists each stage with its status, approach and explanation, and a number for one not reached", () => {
    const read = text(reportOf(stages));
    expect(read).toContain("of 3 stages passed");
    expect(read).toMatch(/Stage 1 Passed Title 1 What stage 1 asked for Stage 1 Text of stage 1\. Intended approach Walk back\. Your explanation I walked back\./);
    expect(read).toMatch(/Stage 2 Not passed Title 2 .* Intended approach Search wide\. Stage 3 Not reached What would help most/);
    expect(html(reportOf(stages))).toMatch(/aria-label="Stages">(<li[^>]*><\/li>){3}<\/ol>/);
  });

  it("links a stage to the run that first passed it", () => {
    const markup = html(reportOf(stages, { links: { areas: {}, suggestions: [], tickets: {}, stages: { S1: 14, S2: null } } }));
    expect([...markup.matchAll(/replay\/(\d+)" aria-label="Show ([^"]+) in/g)].map((m) => [m[2], m[1]])).toEqual([["stage 1", "14"]]);
  });

  it("a report saved before stages existed still shows its tickets", () => {
    const old = text(reportOf(undefined, {
      rulesVersion: 1, finalScore: null, tickets: [{ id: "T1", ticket: "It breaks", status: "fixed", file: "a.ts", category: "logic", fix: "Do it", explanation: null }],
    }));
    expect(old).toContain("of 1 bugs fixed");
    expect(old).toMatch(/Tickets T1 Fixed logic It breaks Where a\.ts Fix Do it/);
    expect(old).not.toMatch(/stage/i);
  });
});
