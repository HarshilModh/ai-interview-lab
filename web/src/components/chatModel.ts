import type { AssistantView, ConversationTurn, ToolActivity, Tier, TurnEvent } from "../api";

/**
 * THE CHAT'S DATA, WITHOUT ANY SCREEN CODE.
 *
 * Everything here is a plain function over plain data, so it can be tested without a
 * browser. ChatPanel.tsx holds the state and the screen; this file knows:
 *
 *   - what one conversation turn looks like on screen (`Shown`),
 *   - how the server's saved conversation becomes that shape (`fromServer`),
 *   - where a steering message sits inside a reply (`layoutTurn`),
 *   - how a queued prompt absorbs a steering message that was not delivered (`joinQueued`),
 *   - how the reply text is cut into fenced code blocks (`parseReply`), blocks of prose such as
 *     lists (`proseBlocks`) and styled pieces of a line (`inlinePieces`),
 *   - how the files it looked at are summed up in a few words (`toolSummary`),
 *   - which provider and model the next prompt can use (`modelChoices`, `startingChoice`).
 */

/** A message the candidate added while a reply was streaming. */
export interface Steer {
  id: string;
  text: string;
  /** pending: sent, no answer yet. delivered: the model got it. missed: it came too late (see `reason`). */
  state: "pending" | "delivered" | "missed";
  /** For a delivered steer: how many characters of the reply came before it. */
  atChar: number | null;
  reason: string | null;
}

/** One prompt, with its steering messages and its reply, as the chat shows it. */
export interface Shown {
  /** A stable React key: `p<seq>` for saved turns, `live<n>` for turns made in this tab. */
  key: string;
  text: string;
  openFile: string | null;
  steers: Steer[];
  reply: string;
  tools: ToolActivity[];
  /** True while the reply is streaming. */
  live: boolean;
  /** Why the reply ended (complete, stopped, step-limit...), null while it streams. */
  endReason: string | null;
  /** The server's one-line explanation when a reply did not end normally. */
  note: string | null;
  /** The turn failed or was refused; `kind` is the server's error class (for example invalid-key). */
  error: { message: string; kind: string } | null;
}

/** The server's `done` event, as the chat applies it (a reply that ended, normally or not). */
type DoneEvent = Extract<TurnEvent, { type: "done" }>;
/** The server's `error` event: the turn failed before any reply text, or was refused. */
type ErrorEvent = Extract<TurnEvent, { type: "error" }>;

/**
 * A reply ended: stop streaming and keep why it ended and the server's note. A request the
 * provider declined ends this way too (endReason "declined"), with its own note, and keeps
 * whatever text came before the decline.
 */
export function endTurn(t: Shown, e: Pick<DoneEvent, "endReason" | "note">): Shown {
  return { ...t, live: false, endReason: e.endReason, note: e.note };
}

/** A turn failed: stop streaming and show the server's message, with its kind (invalid-key, overloaded...). */
export function failTurn(t: Shown, e: Pick<ErrorEvent, "message" | "kind">): Shown {
  return { ...t, live: false, error: { message: e.message, kind: e.kind } };
}

/**
 * The line shown under a reply that did not end normally: the server's note (stopped,
 * step limit, declined...). Nothing for a normal end, or when there is no note.
 */
export function turnNote(t: Pick<Shown, "endReason" | "note">): string | null {
  return t.endReason && t.endReason !== "complete" && t.note ? t.note : null;
}

/**
 * Whether an error is worth a shortcut to the settings screen. Only a refused key is:
 * a busy provider, a rate limit or a bad connection is fixed by waiting and trying again.
 */
export const errorOpensSettings = (kind: string) => kind === "invalid-key";

/** A turn the candidate just sent, before the server has said anything. */
export function newLiveTurn(key: string, text: string, openFile: string | null): Shown {
  return { key, text, openFile, steers: [], reply: "", tools: [], live: true, endReason: null, note: null, error: null };
}

/** The server's saved turn (rebuilt from the session log) in the shape the chat shows. */
export function fromServer(t: ConversationTurn): Shown {
  return {
    key: `p${t.promptSeq}`,
    text: t.text,
    openFile: t.openFile,
    steers: t.steers.map((s) => ({
      id: s.id,
      text: s.text,
      state: s.delivered ? "delivered" : "missed",
      atChar: s.atChar,
      reason: s.reason,
    })),
    reply: t.reply?.text ?? "",
    tools: t.reply?.toolCalls ?? [],
    live: false,
    endReason: t.reply?.endReason ?? null,
    note: t.reply?.note ?? null,
    error: null,
  };
}

/** One piece of a turn's body, in reading order: a stretch of reply text, or a steering message. */
export type Part = { kind: "reply"; text: string } | { kind: "steer"; steer: Steer };

/**
 * Put each delivered steering message where it was added: after `atChar` characters of the
 * reply. Steers that were not delivered, or are still pending, are not part of the reading
 * order; the screen shows them after the reply.
 */
export function layoutTurn(turn: Pick<Shown, "reply" | "steers">): Part[] {
  const placed = turn.steers
    .filter((s) => s.state === "delivered")
    // Stable sort: two steers at the same point keep the order they were sent in.
    .map((s, i) => ({ s, i, at: Math.min(Math.max(s.atChar ?? turn.reply.length, 0), turn.reply.length) }))
    .sort((a, b) => a.at - b.at || a.i - b.i);
  const parts: Part[] = [];
  let pos = 0;
  for (const { s, at } of placed) {
    if (at > pos) parts.push({ kind: "reply", text: turn.reply.slice(pos, at) });
    parts.push({ kind: "steer", steer: s });
    pos = at;
  }
  if (pos < turn.reply.length || parts.length === 0) parts.push({ kind: "reply", text: turn.reply.slice(pos) });
  return parts;
}

/** A steering message that missed its turn joins the queued prompt rather than replacing it. */
export function joinQueued(queued: string | null, missed: string): string {
  return queued ? `${queued}\n\n${missed}` : missed;
}

// ---------------- reply text ----------------

/** One block of a reply: prose, or a fenced code block. */
export type Seg =
  | { kind: "text"; text: string }
  | { kind: "code"; lang: string | null; text: string; /** false while the closing fence has not arrived yet */ closed: boolean };

// An opening fence: up to 3 spaces, then 3+ backticks or tildes, then the info string.
const OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;

/**
 * Cut a reply into prose and fenced code blocks. The same Markdown rules the server uses
 * to number a reply's code blocks, so what Copy puts on the clipboard is the block the
 * paste matcher later looks for. A block with no closing fence runs to the end of the text
 * (that is what a reply looks like while it is still streaming).
 */
export function parseReply(text: string): Seg[] {
  const lines = text.split("\n");
  const segs: Seg[] = [];
  let prose: string[] = [];
  const flushProse = () => {
    if (prose.length) segs.push({ kind: "text", text: prose.join("\n") });
    prose = [];
  };
  let i = 0;
  while (i < lines.length) {
    const open = OPEN.exec(lines[i]);
    // Not a fence, or a backtick fence with a backtick in its info string (that is inline code).
    if (!open || (open[2][0] === "`" && open[3].includes("`"))) {
      prose.push(lines[i]);
      i++;
      continue;
    }
    flushProse();
    const indent = open[1].length;
    const fenceChar = open[2][0];
    const lang = open[3].trim().split(/\s+/)[0] || null;
    // The closing fence: the same character, at least as long, nothing else on the line.
    const close = new RegExp(`^ {0,3}\\${fenceChar}{${open[2].length},}\\s*$`);
    const body: string[] = [];
    i++;
    while (i < lines.length && !close.test(lines[i])) {
      body.push(lines[i].replace(new RegExp(`^ {0,${indent}}`), ""));
      i++;
    }
    const closed = i < lines.length;
    i++; // past the closing fence
    segs.push({ kind: "code", lang, text: body.join("\n"), closed });
  }
  flushProse();
  return segs;
}

/** Prose to paragraphs: blank lines separate them, and lines inside one keep their breaks. */
export function paragraphs(text: string): string[] {
  return text.split(/\n{2,}/).map((p) => p.replace(/^\n+|\n+$/g, "")).filter((p) => p.trim() !== "");
}

/** A stretch of one line of prose: plain, `inline code`, **strong** or *emphasised* (or both). */
export interface Piece {
  code: boolean;
  text: string;
  strong?: true;
  em?: true;
}

// The next thing worth styling: a code span, **strong**, a [label](target) link, or *emphasis*.
// Underscores are left alone on purpose: in a chat about code they are names (`__init__`, snake_case).
// A star next to a slash is a file pattern (src/**/*.ts), not a mark.
const INLINE = /`([^`\n]+)`|\*\*(?!\/)(\S(?:(?:`[^`\n]+`|[^`])*?\S)?)\*\*|\[([^\]\n]+)\]\(([^()\s]+)\)|\*([^\s*/](?:(?:`[^`\n]+`|[^*`\n])*?[^\s*])?)\*(?![\w*])/g;

/**
 * One paragraph to pieces. Never HTML, so nothing here can run. A link is never made
 * clickable: its label is shown, followed by the address when it leads to a website.
 *
 * `open` is true for the last paragraph of a reply that is still streaming: a `**` or a
 * backtick whose partner has not arrived yet is then closed early, so the marks do not
 * flash on screen while the words come in.
 */
export function inlinePieces(text: string, open = false): Piece[] {
  if (open) {
    const last = text.slice(text.lastIndexOf("\n") + 1);
    const outside = last.replace(/`[^`]*`/g, "");
    if (outside.includes("`")) text += text.endsWith("`") ? "" : "`";
    if ((outside.replace(/`.*$/, "").match(/\*\*/g) ?? []).length % 2) text = /\*\*$/.test(text) ? text.slice(0, -2) : `${text.trimEnd()}**`;
  }
  const out: Piece[] = [];
  const add = (piece: Piece) => {
    const prev = out[out.length - 1];
    // Neighbouring plain text (around a mark that turned out to be literal) stays one piece.
    if (prev && !prev.code && !piece.code && prev.strong === piece.strong && prev.em === piece.em) prev.text += piece.text;
    else if (piece.text) out.push(piece);
  };
  let pos = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index!;
    const [whole, code, strong, label, target, em] = m;
    // `2*3*4` is a sum, not emphasis.
    if (em !== undefined && /[\w*/]/.test(text[at - 1] ?? "")) continue;
    add({ code: false, text: text.slice(pos, at) });
    if (code !== undefined) add({ code: true, text: code });
    else if (label !== undefined) {
      for (const piece of inlinePieces(label)) add(piece);
      if (/^https?:/i.test(target) && target !== label) add({ code: false, text: ` (${target})` });
    } else if (strong !== undefined) for (const piece of inlinePieces(strong)) add({ ...piece, strong: true });
    else for (const piece of inlinePieces(em)) add({ ...piece, em: true });
    pos = at + whole.length;
  }
  add({ code: false, text: text.slice(pos) });
  return out;
}

/** One block of prose. A list item and a quote hold blocks of their own, so lists can nest. */
export type Block =
  | { kind: "p"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: Block[][] }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "rule" };

const HEADING = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const ITEM = /^(\s*)([-*\u2022]|(\d{1,3})[.)])(\s+)(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const indentOf = (line: string) => line.length - line.trimStart().length;

/**
 * Prose to blocks: the small part of Markdown that models write in a chat (headings, lists,
 * quotes, tables, rules). Anything else stays a paragraph, exactly as it was written.
 */
export function proseBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    for (const p of paragraphs(para.join("\n"))) out.push({ kind: "p", text: p });
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      out.push({ kind: "heading", text: heading[1] });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      flush();
      out.push({ kind: "rule" });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      flush();
      const inner: string[] = [];
      for (let m; i < lines.length && (m = QUOTE.exec(lines[i])); i++) inner.push(m[1]);
      out.push({ kind: "quote", blocks: proseBlocks(inner.join("\n")) });
      continue;
    }
    if (line.includes("|") && lines[i + 1]?.includes("|") && TABLE_RULE.test(lines[i + 1])) {
      flush();
      const head = cells(line);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) {
        const row = cells(lines[i]);
        rows.push(head.map((_, c) => row[c] ?? ""));
      }
      out.push({ kind: "table", head, rows });
      continue;
    }
    const first = ITEM.exec(line);
    // Inside a paragraph only "1." may start a numbered list, so "...in\n2024. Then" stays prose.
    if (first && (para.length === 0 || first[3] === undefined || first[3] === "1")) {
      flush();
      const base = first[1].length;
      const ordered = first[3] !== undefined;
      const items: Block[][] = [];
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        // A new item of this list: same kind of marker, not indented under the one before.
        if (!m || (m[3] !== undefined) !== ordered || m[1].length < base || m[1].length > base + 1 || RULE.test(lines[i])) break;
        const inner = m[1].length + m[2].length + Math.min(m[4].length, 4);
        const body = [m[5]];
        for (i++; i < lines.length; i++) {
          const next = lines[i];
          if (next.trim() === "") {
            // A blank line stays inside the item only when what follows is indented under it.
            const after = lines.slice(i).find((l) => l.trim() !== "");
            if (after === undefined || indentOf(after) < base + 2) break;
            body.push("");
            continue;
          }
          const depth = indentOf(next);
          if (depth < base + 2 && (ITEM.test(next) || HEADING.test(next) || RULE.test(next) || QUOTE.test(next))) break;
          body.push(next.slice(Math.min(depth, inner)));
        }
        items.push(proseBlocks(body.join("\n")));
        // Blank lines between two items of the same list do not end it.
        let j = i;
        while (j < lines.length && lines[j].trim() === "") j++;
        if (j > i && j < lines.length && ITEM.test(lines[j])) i = j;
      }
      out.push({ kind: "list", ordered, start: ordered ? Number(first[3]) : 1, items });
      continue;
    }
    para.push(line);
    i++;
  }
  flush();
  return out;
}

/** What the assistant looked at in one turn, in a few words: "Read 3 files, listed files". */
export function toolSummary(tools: ToolActivity[]): string {
  const ok = tools.filter((t) => t.ok);
  const files = new Set(ok.filter((t) => t.tool === "read_file").map((t) => t.target)).size;
  const searches = ok.filter((t) => t.tool === "search").length;
  const refused = tools.length - ok.length;
  const parts = [
    files ? `read ${files} file${files === 1 ? "" : "s"}` : "",
    searches ? `searched ${searches === 1 ? "once" : `${searches} times`}` : "",
    ok.some((t) => t.tool === "list_files") ? "listed files" : "",
    refused ? `${refused} refused` : "",
  ].filter(Boolean);
  const text = parts.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : `${tools.length} steps`;
}

// ---------------------------------------------------------------------------
// WHICH PROVIDER AND MODEL ANSWERS THE NEXT PROMPT
// ---------------------------------------------------------------------------

type OnAssistant = Extract<AssistantView, { enabled: true }>;

/** One entry of the model menu: a provider's model for a tier. */
export interface ModelChoice {
  provider: string;
  tier: Tier;
  model: string;
}

/** The provider's name as the menu shows it. An unknown id is shown as it is. */
export const providerLabel = (id: string) => ({ gemini: "Gemini", claude: "Claude", fake: "Fake" })[id] ?? id;

/** Every provider and tier the attempt recorded, in a fixed order: providers as listed, strong before weak. */
export function modelChoices(a: OnAssistant): ModelChoice[] {
  const out: ModelChoice[] = [];
  for (const [provider, rec] of Object.entries(a.providers)) {
    for (const tier of ["strong", "weak"] as Tier[]) {
      const model = rec.models[tier];
      if (model) out.push({ provider, tier, model });
    }
  }
  return out;
}

/**
 * What the next prompt uses before the candidate picks anything: the provider and tier of
 * the last reply (so a switch is kept after a reload), otherwise the attempt's starting
 * ones. A reply from a provider or tier the attempt can't use any more is ignored.
 */
export function startingChoice(
  a: OnAssistant,
  last?: { provider: string | null; tier: Tier | null } | null,
): { provider: string; tier: Tier } {
  const provider = last?.provider && a.providers[last.provider] ? last.provider : a.provider;
  const tier = last?.tier && a.providers[provider]?.models[last.tier] ? last.tier : a.tier;
  return { provider, tier };
}

/** The context window to measure `contextTokens` against: that of the provider that produced them. */
export function windowFor(a: OnAssistant, provider: string | null): number | null {
  return (provider ? a.providers[provider]?.contextWindow : undefined) ?? a.contextWindow;
}
