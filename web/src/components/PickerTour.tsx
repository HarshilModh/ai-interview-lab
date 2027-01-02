import type { TemplateInfo } from "../api";
import { ChatIcon, EyeIcon, GaugeIcon } from "./Icons";
import type { Step } from "./Tour";

/** THE TOUR OF THE CHALLENGE PAGE (Tour.tsx). With only one tech stack, for example, there is no step for it. */

/** What each shipped round is good for. A round without an entry shows its own summary. */
const GOOD_FOR: Record<string, string> = {
  "bugfix-open-assistant": "Ask as much as you like. It explains and gives hints, but you write every fix.",
  "bugfix-limited-assistant": "Little help: it sees only the file you have open, and its answers are limited.",
  "bugfix-untrusted-assistant": "It suggests changes, and some may be wrong. Practise checking them.",
  "staged-build": "Build a feature step by step instead of fixing bugs.",
  "free-practice": "No clock. You choose the assistant, or play without one.",
};

/** `counted`: whether this person's rounds are counted, as in hosted mode. */
export function tourSteps(templates: TemplateInfo[], counted: boolean): Step[] {
  return [
    {
      at: "challenge",
      title: "Challenge",
      body: (
        <>
          <p>The project you work in. Each one is small, but has several files and tests, like a real one.</p>
          <p>With <strong>bugs</strong>, you get bug reports and fix the code. They are drawn from a larger pool, so playing again usually gives you different ones. With <strong>stages</strong>, you build a feature.</p>
        </>
      ),
    },
    {
      at: "stack",
      title: "Tech stack",
      body: <p>The same problems, written with another framework. Choose the one you want to practise. A problem that doesn't have it is shown in its own.</p>,
    },
    {
      at: "round",
      title: "Round",
      body: (
        <>
          <p>The rules you play by: how much time you have, and what the AI assistant may do.</p>
          <dl>
            {templates.map((t) => (
              <div key={t.id}><dt>{t.name}</dt><dd>{GOOD_FOR[t.id] ?? t.summary}</dd></div>
            ))}
          </dl>
        </>
      ),
    },
    {
      at: "assistant",
      title: "AI assistant",
      body: (
        <>
          <p>A chat beside your code. It can't change files or run commands. It uses your own Gemini or Claude key.</p>
          <dl>
            <div><dt><EyeIcon width={12} height={12} /> What it can see</dt><dd>The full repository, or only the file you have open.</dd></div>
            <div><dt><GaugeIcon width={12} height={12} /> Model</dt><dd>Strong is more capable. Weak is quicker, and more often wrong.</dd></div>
            <div><dt><ChatIcon width={12} height={12} /> Messages</dt><dd>How many answers you can get in the round.</dd></div>
          </dl>
          <p>You choose these in Free practice. In the other rounds they are fixed.</p>
        </>
      ),
    },
    {
      at: "start",
      title: "Start",
      body: (
        <>
          <p>Opens the project and starts the clock, if the round has one. When you finish, a report shows how you worked.</p>
          {counted && <p>A round counts for today once it starts, even if you end it early.</p>}
          <p><strong>First time here?</strong> Choose Free practice. There is no clock, and you don't need an AI key.</p>
        </>
      ),
    },
  ];
}
