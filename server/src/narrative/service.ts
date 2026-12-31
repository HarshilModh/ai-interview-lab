import { assistantFor } from "../assistant/AIProvider.js";
import type { Deps } from "../attempts.js";
import type { Challenge } from "../challenges.js";
import { HttpError } from "../errors.js";
import { reportFor } from "../finish.js";
import { RoundGone, type AttemptRecord } from "../store/Store.js";
import { narrativeWriter, renderNarrativeMarkdown, writeNarrative, type Narrative, type NarrativeWriter } from "./write.js";

/**
 * The narrative's two requests, used by the routes in app.ts. Nothing else calls the model
 * for it: finishing and reading the report never do. Writing one saves meta/narrative.*
 * only; it appends no event and changes no report file or record.
 */

function requireEnded(rec: AttemptRecord): void {
  if (rec.status !== "ended") throw new HttpError(409, "the narrative is available once the attempt has ended");
}

export interface NarrativeState {
  narrative: Narrative | null;
  writer: NarrativeWriter;
}

/** `GET /api/attempts/:id/narrative`: the saved narrative, and whether one can be written. */
export async function narrativeFor(deps: Deps, rec: AttemptRecord): Promise<NarrativeState> {
  requireEnded(rec);
  return {
    narrative: (await deps.store.getNarrative(rec.id)) as Narrative | null,
    writer: narrativeWriter(await assistantFor(deps, rec.owner), rec),
  };
}

/** Attempts whose narrative is being written by this process: one paid call at a time. */
const inFlight = new Map<string, AbortController>();

export const isWriting = (id: string): boolean => inFlight.has(id);
/** The round is being deleted: end the call. */
export const dropNarrative = (id: string): void => inFlight.get(id)?.abort(new RoundGone());

/** `POST /api/attempts/:id/narrative`: write one. The saved one is replaced only on success. */
export async function writeNarrativeFor(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<NarrativeState> {
  requireEnded(rec);
  if (inFlight.has(rec.id)) throw new HttpError(409, "a narrative is already being written for this attempt");
  const control = new AbortController();
  inFlight.set(rec.id, control);
  try {
    const { links: _links, ...report } = await reportFor(deps, rec, c);
    const events = await deps.store.readEvents(rec.id);
    const service = await assistantFor(deps, rec.owner);
    const narrative = await writeNarrative({ service, rec, report, events, signal: control.signal });
    await deps.store.putNarrative(rec.id, narrative, renderNarrativeMarkdown(narrative, report));
    return { narrative, writer: narrativeWriter(service, rec) };
  } finally {
    inFlight.delete(rec.id);
  }
}
