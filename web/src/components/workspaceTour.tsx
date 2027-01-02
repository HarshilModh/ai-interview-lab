import type { Attempt } from "../api";
import { ChatIcon } from "./Icons";
import type { Step } from "./Tour";

/** THE TOUR OF THE WORKSPACE (Tour.tsx), in the order in which a round is worked on. */
export function workspaceSteps(attempt: Attempt): Step[] {
  const staged = attempt.stages !== null;
  const timed = attempt.secondsLeft !== null;
  return [
    {
      at: "task",
      title: "Your task",
      body: (
        <>
          <p>Start here, in the Task tab.</p>
          <dl>
            <div><dt>Task</dt><dd>{staged ? "What to build, one stage at a time." : "What to fix. Each ticket is a bug report, and it doesn't say where the bug is."}</dd></div>
            <div><dt>Rubric</dt><dd>What your report scores, and what earns full marks.</dd></div>
            {attempt.assistant.enabled && (
              <div><dt><ChatIcon width={12} height={12} /> Assistant</dt><dd>Ask about the code. It can't change files or run commands.</dd></div>
            )}
          </dl>
          {timed && <p>The clock keeps running during this tour.</p>}
        </>
      ),
    },
    {
      at: "files",
      title: "Files",
      body: <p>The whole project. Click a file to open it, or type part of its name to find it.</p>,
    },
    {
      at: "editor",
      title: "Editor",
      body: <p>Change the code here. A dot on a tab means it has changes you haven't saved. Save with <strong>{/Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "") ? "⌘ S" : "Ctrl S"}</strong>.</p>,
    },
    {
      at: "output",
      title: "Tests and terminal",
      body: <p>Test results show up here, with the output under them. The terminal runs any other command in the project's sandbox.</p>,
    },
    {
      at: "run",
      title: "Run tests",
      body: (
        <>
          <p>Saves your files, runs the tests and updates your score. Run them as often as you like.</p>
          <p><strong>Good habit:</strong> run them once before you change anything.</p>
        </>
      ),
    },
    {
      at: "clock",
      title: "Time left",
      body: <p>At zero the round finishes by itself, and changes you haven't saved are lost.</p>,
    },
    {
      at: "finish",
      title: "Finish",
      body: <p>Ends the round when you are done. The tests run one last time, you explain {staged ? "the stages you passed" : "your fixes"}, and then you get your report.</p>,
    },
  ];
}
