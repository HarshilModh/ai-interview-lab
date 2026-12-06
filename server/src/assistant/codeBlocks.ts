/**
 * CODE BLOCKS IN REPLIES, AND MATCHING PASTES AGAINST THEM.
 *
 * Why this exists: a later scorecard wants to know "did the candidate paste the
 * assistant's code, and which piece?". Two halves:
 *
 *   1. extractCodeBlocks(reply)   When a reply ends, find its ``` fenced blocks and
 *                                 number them 0, 1, 2... The reply event stores them.
 *   2. matchPaste(text, replies)  When the browser reports a paste, compare the pasted
 *                                 text with every stored block and pick the best one.
 *
 * Comparison ignores formatting (indentation, extra spaces, blank lines), because an
 * editor re-indents pasted code. A tiny paste (a lone "}") never counts as a match.
 */

/** One fenced block from a reply: its position, its language label (if any) and its text. */
export interface CodeBlock {
  index: number; // 0 for the first block in the reply, 1 for the next...
  lang: string | null; // the word after the opening fence, e.g. "ts" in ```ts
  text: string;
}

// An opening fence: up to 3 spaces, then 3+ backticks or 3+ tildes, then the "info string".
// Group 1 = the indentation, group 2 = the fence itself, group 3 = the info string.
const OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;

/**
 * Find the fenced code blocks in a reply (Markdown rules, simplified):
 *   - a block opens with ``` or ~~~ (three or more) and closes with the same character,
 *     at least as many of them, and nothing else on the line;
 *   - a backtick fence's info string may not contain a backtick (that's inline code);
 *   - lines inside lose the indentation the opening fence had;
 *   - a block that never closes runs to the end of the reply.
 */
export function extractCodeBlocks(reply: string): CodeBlock[] {
  const lines = reply.split(/\r?\n/);
  const blocks: CodeBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const open = OPEN.exec(lines[i]);
    // Not a fence, or "```foo`bar" (a backtick in the info string means it isn't one): move on.
    if (!open || (open[2][0] === "`" && open[3].includes("`"))) {
      i++;
      continue;
    }
    const indent = open[1].length;
    const fenceChar = open[2][0];
    const fenceLen = open[2].length;
    // The language is the first word of the info string: "ts title=x" -> "ts".
    const lang = open[3].trim().split(/\s+/)[0] || null;
    // The closing fence: same character, at least as long, only spaces after it.
    const close = new RegExp(`^ {0,3}\\${fenceChar}{${fenceLen},}\\s*$`);
    const body: string[] = [];
    i++; // step past the opening fence
    while (i < lines.length && !close.test(lines[i])) {
      // Remove up to `indent` leading spaces, matching the opening fence's indentation.
      body.push(lines[i].replace(new RegExp(`^ {0,${indent}}`), ""));
      i++;
    }
    i++; // step past the closing fence (or past the end, for an unclosed block)
    blocks.push({ index: blocks.length, lang, text: body.join("\n") });
  }
  return blocks;
}

/**
 * The form two pieces of code are compared in: one entry per non-empty line, each
 * line trimmed and with runs of spaces/tabs squeezed to one space. So
 * "  if (x)  {" and "if (x) {" compare equal, and blank lines don't matter.
 */
export function normalizeLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line !== "");
}

/** A paste shorter than both of these is too small to say where it came from. */
const MIN_PARTIAL_LINES = 2;
const MIN_PARTIAL_CHARS = 40;

/** One earlier reply, as stored in its reply event: its event number and its blocks. */
export interface ReplyBlocks {
  replySeq: number;
  blocks: CodeBlock[];
}

/** The result of matching a paste: which reply, which block, and how. */
export interface PasteMatch {
  replySeq: number;
  block: number;
  /** exact: the paste IS the block. partial: the paste is a run of lines inside it. */
  kind: "exact" | "partial";
}

// True when `needle` appears as consecutive entries somewhere in `hay`.
export function containsRun(hay: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > hay.length) return false;
  for (let start = 0; start + needle.length <= hay.length; start++) {
    let ok = true;
    for (let k = 0; k < needle.length && ok; k++) ok = hay[start + k] === needle[k];
    if (ok) return true;
  }
  return false;
}

/**
 * The best match for pasted text among earlier replies' blocks, or null.
 *
 * "Best" means: an exact match beats a partial one; between equals, the most recent
 * reply wins (the candidate most likely copied what they just read); within one reply,
 * the first block wins. A partial match needs at least two lines or 40 characters.
 */
export function matchPaste(pasted: string, replies: ReplyBlocks[]): PasteMatch | null {
  const p = normalizeLines(pasted);
  if (p.length === 0) return null; // only whitespace: nothing to match
  const bigEnough = p.length >= MIN_PARTIAL_LINES || p.join("\n").length >= MIN_PARTIAL_CHARS;
  // Newest reply first, so the first hit of each kind is the most recent one.
  const newestFirst = [...replies].sort((a, b) => b.replySeq - a.replySeq);
  let partial: PasteMatch | null = null;
  for (const r of newestFirst) {
    for (const b of r.blocks) {
      const lines = normalizeLines(b.text);
      // Exact: same lines, same order. Nothing can beat a newer exact match, so stop.
      if (lines.length === p.length && lines.every((l, k) => l === p[k])) {
        return { replySeq: r.replySeq, block: b.index, kind: "exact" };
      }
      // Partial: remember the first (newest) one, but keep looking for an exact match.
      if (!partial && bigEnough && containsRun(lines, p)) {
        partial = { replySeq: r.replySeq, block: b.index, kind: "partial" };
      }
    }
  }
  return partial;
}

/** True when `needle`'s lines appear, in order and together, in `hay` (both normalised). */
export function containsLines(hay: string, needle: string): boolean {
  return containsRun(normalizeLines(hay), normalizeLines(needle));
}
