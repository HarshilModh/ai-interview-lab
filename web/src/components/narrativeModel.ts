import type { Narrative, NarrativeParagraph } from "../api";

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
