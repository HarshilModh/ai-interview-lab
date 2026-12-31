import type { Judgement, Narrative, NarrativeParagraph, Report } from "../api";

/** The narrative's text, without any screen code: where the citations are and how many are missing. */

export type NarrativePiece = { text: string } | { seq: number; found: boolean };

/** A paragraph as plain text and citations, in reading order. */
export function citationPieces({ text, citations }: NarrativeParagraph): NarrativePiece[] {
  const found = new Set(citations.filter((c) => c.found).map((c) => c.seq));
  return text
    .split(/(\[#\d+\])/)
    .filter((part) => part !== "")
    .map((part) => {
      const seq = /^\[#(\d+)\]$/.exec(part)?.[1];
      return seq === undefined ? { text: part } : { seq: Number(seq), found: found.has(Number(seq)) };
    });
}

/** How many different events the narrative cites that the log does not have. */
export function missingCitations(n: Narrative): number {
  return new Set([n.overview, ...n.areas].flatMap((p) => p.citations).filter((c) => !c.found).map((c) => c.seq)).size;
}

export const VERDICT_TEXT: Record<Judgement["verdict"], string> = { right: "Right", partly: "Partly right", wrong: "Not right" };

/** The Explanation row of the scorecard, which holds no score: what the model found, or why there is nothing yet. */
export function explanationSummary(report: Report, narrative: Narrative | null | undefined): string {
  const given = (report.stages ?? report.tickets).filter((x) => "explanation" in x && x.explanation).length;
  if (given === 0) return "You gave no explanations.";
  if (!narrative) return "Not judged yet. Write the narrative to have them judged.";
  if (!narrative.explanations) return "This narrative was written before explanations were judged. Rewrite it to have them judged.";
  const count = (v: Judgement["verdict"]) => narrative.explanations!.filter((j) => j.verdict === v).length;
  const missing = given - narrative.explanations.length;
  const parts = [`${count("right")} of ${given} right`];
  if (count("partly")) parts.push(`${count("partly")} partly right`);
  if (count("wrong")) parts.push(`${count("wrong")} not right`);
  if (missing) parts.push(`${missing} not judged`);
  return `${parts.join(", ")}. The model's judgement, not part of the band.`;
}
