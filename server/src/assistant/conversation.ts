import type { LabEvent } from "../store/Store.js";
import type { CodeBlock } from "./codeBlocks.js";

/**
 * THE CHAT, REBUILT FROM THE SESSION LOG.
 *
 * The server keeps no separate chat history: the `prompt`, `steer` and `reply` events ARE the
 * conversation. So after a page reload or a server restart, the browser asks for
 * GET /api/attempts/:id/assistant/conversation and gets the same prompts and replies.
 *
 * Attachments were never stored (only "a selection was attached: yes/no"), so they
 * can't come back; tool activity can, by kind, target and outcome.
 */

export interface ConversationTurn {
  promptSeq: number;
  ts: string;
  text: string; // what the candidate typed
  context: string; // "full-repo" or "current-file"
  openFile: string | null;
  selection: boolean; // whether a selection was attached
  testOutput: boolean; // whether test output was attached
  /**
   * Messages sent while the reply streamed. A delivered one goes after `atChar`
   * characters of the reply text; one that wasn't delivered has `atChar: null` and a reason.
   */
  steers: { id: string; text: string; delivered: boolean; atChar: number | null; reason: string | null }[];
  /** Null while the reply is still being produced, or if the server stopped mid-turn. */
  reply: {
    replySeq: number;
    text: string;
    blocks: CodeBlock[];
    toolCalls: { tool: string; target: string; ok: boolean }[];
    endReason: string;
    note: string | null;
    charged: boolean;
    modelId: string;
    /** The tier the candidate picked for this prompt; null on replies logged before tiers could be switched. */
    tier: "strong" | "weak" | null;
    /** The provider that answered ("gemini", "claude"); null on replies logged before the provider was recorded. */
    provider: string | null;
    /** Input tokens of the reply's last model call (how full the context window was); null if unknown. */
    contextTokens: number | null;
  } | null;
}

export function conversationFromEvents(events: LabEvent[]): ConversationTurn[] {
  // Index the replies and steers by the prompt they belong to.
  const replies = new Map<number, LabEvent>();
  const steers = new Map<number, ConversationTurn["steers"]>();
  for (const e of events) {
    if (typeof e.data.promptSeq !== "number") continue;
    if (e.type === "reply") replies.set(e.data.promptSeq, e);
    if (e.type === "steer") {
      const list = steers.get(e.data.promptSeq) ?? [];
      list.push({
        id: String(e.data.id ?? ""),
        text: String(e.data.text ?? ""),
        delivered: e.data.delivered === true,
        atChar: typeof e.data.atChar === "number" ? e.data.atChar : null,
        reason: typeof e.data.reason === "string" ? e.data.reason : null,
      });
      steers.set(e.data.promptSeq, list);
    }
  }
  const turns: ConversationTurn[] = [];
  for (const e of events) {
    if (e.type !== "prompt") continue;
    const d = e.data;
    const r = replies.get(e.seq);
    turns.push({
      promptSeq: e.seq,
      ts: e.ts,
      text: String(d.text ?? ""),
      context: String(d.context ?? ""),
      openFile: typeof d.openFile === "string" ? d.openFile : null,
      selection: d.selection === true,
      testOutput: d.testOutput === true,
      steers: steers.get(e.seq) ?? [],
      reply: r
        ? {
            replySeq: r.seq,
            text: String(r.data.text ?? ""),
            blocks: Array.isArray(r.data.blocks) ? (r.data.blocks as CodeBlock[]) : [],
            // Copied field by field: only what the chat shows.
            toolCalls: Array.isArray(r.data.toolCalls)
              ? (r.data.toolCalls as { tool: string; target: string; ok: boolean }[]).map((t) => ({
                  tool: t.tool,
                  target: t.target,
                  ok: t.ok,
                }))
              : [],
            endReason: String(r.data.endReason ?? "complete"),
            note: typeof r.data.note === "string" ? r.data.note : null,
            charged: r.data.charged === true,
            modelId: String(r.data.modelId ?? ""),
            tier: r.data.tier === "strong" || r.data.tier === "weak" ? r.data.tier : null,
            provider: typeof r.data.provider === "string" ? r.data.provider : null,
            contextTokens: typeof r.data.contextTokens === "number" ? r.data.contextTokens : null,
          }
        : null,
    });
  }
  return turns;
}
