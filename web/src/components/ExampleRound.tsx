import type { CSSProperties } from "react";
import { ChatIcon, CheckIcon, CloseIcon, FileIcon } from "./Icons";

/** Beside the sign-in: what a round leaves behind. The same example session as on the landing page. */

/** Activity over the round, in percent. `ev` marks the runs and the question that are listed below it. */
const BARS = [32, 100, 21, 37, 53, 15, 16, 46, 18, 35, 49, 15, 44, 100, 25, 14, 39, 38, 16, 27, 47, 100, 39, 15, 48, 19, 26, 52, 100, 49, 15, 48, 22, 41, 100, 30, 18, 36, 51, 24, 17, 44, 33, 100, 100, 20];
const MARKS: Record<number, string> = { 1: "fail", 13: "pass", 21: "ask", 28: "fail", 34: "pass", 43: "pass", 44: "pass" };

const STEPS = [
  { at: "00:41", Icon: CloseIcon, tone: "fail", what: "Test run", about: "0 of 6 fixed, before any change" },
  { at: "09:26", Icon: FileIcon, tone: "", what: "Saved", about: "src/routes/lists.ts" },
  { at: "12:10", Icon: CheckIcon, tone: "pass", what: "Test run", about: "T5 fixed" },
  { at: "18:20", Icon: ChatIcon, tone: "ask", what: "Asked the assistant", about: "names a test" },
  { at: "24:10", Icon: FileIcon, tone: "", what: "Saved", about: "src/services/listService.ts" },
  { at: "26:48", Icon: CheckIcon, tone: "pass", what: "Test run", about: "T2 fixed" },
  { at: "40:35", Icon: CheckIcon, tone: "pass", what: "Test run", about: "T3 and T6 fixed" },
];

const AREAS: [string, number, string][] = [
  ["Reproduce before fixing", 4, "Tests run before any change, first at 00:41"],
  ["Task breakdown", 3, "The most fixed in one run was 2"],
  ["Testing discipline", 4, "At most 2 saves between runs"],
  ["Code quality", 4, "9 lines changed against a minimal 7"],
  ["Time management", 2, "2 fixed by 40 minutes"],
];

export function ExampleRound() {
  return (
    <div className="example" role="img" aria-label="An example report: 4 of 6 bugs fixed, on track, with a score from 1 to 4 for each area, in front of the replay of the same round.">
      <div className="example-stage" aria-hidden="true">
        <div className="example-win example-replay">
          <div className="example-bar"><span>Replay</span><time>41:02</time></div>
          <div className="example-graph">
            {BARS.map((h, i) => <i key={i} className={MARKS[i]} style={{ "--h": `${h}%`, "--i": i } as CSSProperties} />)}
          </div>
          <ol>
            {STEPS.map(({ at, Icon, tone, what, about }) => (
              <li key={at}><time>{at}</time><Icon className={tone} width={13} height={13} /><b>{what}</b><span>{about}</span></li>
            ))}
          </ol>
        </div>
        <div className="example-win example-report">
          <div className="example-bar"><span>Report</span><span>Example</span></div>
          <div className="example-score">
            <p><strong>4</strong> of 6 bugs fixed</p>
            <span className="example-band">On track</span>
          </div>
          <div className="example-strip">{["pass", "pass", "fail", "pass", "pass", "fail"].map((t, i) => <i key={i} className={t} />)}</div>
          <ul>
            {AREAS.map(([name, score, why], row) => (
              <li key={name}>
                <b>{name}</b>
                <span className="example-pips">{[1, 2, 3, 4].map((k) => <i key={k} className={k <= score ? "on" : ""} style={{ "--i": row * 2 + k } as CSSProperties} />)}</span>
                <em>{score}</em>
                <small>{why}</small>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
