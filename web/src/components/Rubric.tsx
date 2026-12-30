import type { Attempt } from "../api";

/** One decimal place at most, as the report writes minutes. */
const minutes = (m: number) => (Number.isInteger(m) ? String(m) : m.toFixed(1));

interface Area {
  label: string;
  /** What earns the top score, worded as the report words it. */
  top: string;
  /** What lowers it. Absent for an area this round does not score. */
  lowers?: string;
}

/**
 * The five scored areas and what earns 4 of 4 in each, taken from the
 * published rules (server/src/grading/scorecard.ts). Nothing here is measured
 * live: the scores are worked out once, at Finish.
 */
function areas(attempt: Attempt): Area[] {
  const staged = attempt.stages !== null;
  const n = attempt.stages?.total ?? attempt.bugCount;
  const limit = attempt.timeLimitMin;
  const third = Math.ceil(n / 3);
  const twoThirds = Math.ceil((2 * n) / 3);
  return [
    { label: "Reproduce before fixing", top: "Run the tests before you change any file.", lowers: "Each file changed before the first run." },
    staged
      ? { label: "Task breakdown", top: "Not scored: the round itself sets the order of work, one stage at a time." }
      : { label: "Task breakdown", top: "No single run fixes more than one bug.", lowers: "Fixing several bugs between two runs." },
    { label: "Testing discipline", top: "A median of at most 2 saves between runs.", lowers: "Long stretches of saves without a run; a regression left at the end caps it at 2." },
    staged
      ? { label: "Code quality", top: "Changed lines at most 2 times the reference change for the stages you passed.", lowers: "Large diffs, changing files no stage needed, changes to protected files." }
      : { label: "Code quality", top: "Changed lines at most 2 times the minimal fix.", lowers: "Large diffs, files no fix needed, changes to protected files." },
    limit === null
      ? { label: "Time management", top: "Not scored: this round has no time limit." }
      : {
          label: "Time management",
          top: `${third} of ${n} ${staged ? "stages passed" : "fixed"} by ${minutes(limit / 3)} min and ${twoThirds} by ${minutes((2 * limit) / 3)} min.`,
          lowers: "Falling behind those marks, or a gap longer than a quarter of the time limit.",
        },
  ];
}

export function Rubric({ attempt }: { attempt: Attempt }) {
  return (
    <div className="rubric">
      <p className="rubric-lede">
        Your report scores each area from 1 to 4 against fixed rules, once you finish. This is what earns a 4.
      </p>
      <ol className="rubric-list">
        {areas(attempt).map((a, i) => (
          <li key={a.label} style={{ "--i": i } as React.CSSProperties}>
            <div className="rubric-head">
              <span className="rubric-num" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="rubric-label">{a.label}</span>
            </div>
            <p className="rubric-top">
              {a.lowers && <span className="rubric-four">4</span>}
              {a.top}
            </p>
            {a.lowers && <p className="rubric-lowers">Lower: {a.lowers}</p>}
          </li>
        ))}
      </ol>
      <p className="rubric-next">
        With an assistant, Prompt quality and Checking the AI are scored too. Checking the AI rewards running the tests after
        using the assistant's code; when the round's assistant may be wrong, a planted mistake left in your code lowers it.
      </p>
    </div>
  );
}
