import fs from "node:fs";
import path from "node:path";
import { addUse, contentHash, ID_RE, PAGE, type AttemptRecord, type LabEvent, type Store, type StoredRun } from "./Store.js";

const HASH_RE = /^[a-f0-9]{64}$/;

/**
 * Stores each attempt under attempts/<id>/meta/: attempt.json, events.jsonl,
 * snapshots/ and runs/. meta/ sits beside the workspace, never inside it.
 */
export class FsStore implements Store {
  /** Per-attempt append queue, so events are written one at a time and in order. */
  private queues = new Map<string, Promise<unknown>>();
  private nextSeq = new Map<string, number>();

  constructor(private readonly root: string) {}

  attemptDir(id: string): string {
    if (!ID_RE.test(id)) throw new Error(`invalid attempt id: ${id}`);
    return path.join(this.root, id);
  }

  private meta(id: string): string {
    return path.join(this.attemptDir(id), "meta");
  }
  private file(id: string): string {
    return path.join(this.meta(id), "attempt.json");
  }
  private eventsFile(id: string): string {
    return path.join(this.meta(id), "events.jsonl");
  }

  /**
   * Attempts made before meta/ existed kept attempt.json and out/ in the
   * attempt folder. Move the record and drop the old result folder.
   */
  private migrateLayout(id: string): void {
    const legacy = path.join(this.attemptDir(id), "attempt.json");
    if (fs.existsSync(this.file(id)) || !fs.existsSync(legacy)) return;
    fs.mkdirSync(this.meta(id), { recursive: true });
    fs.renameSync(legacy, this.file(id));
    fs.rmSync(path.join(this.attemptDir(id), "out"), { recursive: true, force: true });
  }

  async create(record: AttemptRecord): Promise<void> {
    fs.mkdirSync(this.meta(record.id), { recursive: true });
    fs.writeFileSync(this.file(record.id), JSON.stringify(record, null, 2), { flag: "wx" });
  }

  async get(id: string): Promise<AttemptRecord | null> {
    return this.read(id);
  }

  private read(id: string): AttemptRecord | null {
    if (!ID_RE.test(id)) return null;
    try {
      this.migrateLayout(id);
      return JSON.parse(fs.readFileSync(this.file(id), "utf8"));
    } catch {
      return null;
    }
  }

  async update(id: string, patch: Partial<AttemptRecord>): Promise<AttemptRecord> {
    // Nothing may be waited for between reading and writing, or another change in between is lost.
    const current = this.read(id);
    if (!current) throw new Error(`attempt not found: ${id}`);
    const next = { ...current, ...patch, id: current.id, owner: current.owner };
    const tmp = this.file(id) + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
    fs.renameSync(tmp, this.file(id));
    return next;
  }

  /** The folders beside meta/ are the only copy. */
  async getStart(): Promise<null> {
    return null;
  }

  async remove(id: string): Promise<void> {
    if (ID_RE.test(id)) fs.rmSync(this.attemptDir(id), { recursive: true, force: true });
  }

  /** Local mode deletes nothing: the player's rounds are folders on their own disk. */
  shut(): () => void {
    return () => {};
  }
  isShut(): boolean {
    return false;
  }
  erase = (id: string) => this.remove(id);

  async addCloudUse(id: string, kind: "round" | "runs", ran: Parameters<typeof addUse>[1]): Promise<void> {
    const rec = this.read(id);
    if (rec) await this.update(id, { cloudUsage: { ...rec.cloudUsage, [kind]: addUse(rec.cloudUsage?.[kind], ran) } });
  }

  async unfinished(): Promise<AttemptRecord[]> {
    return (await this.list()).filter((r) => r.status !== "ended");
  }

  async listFor(owner: string, before?: string): Promise<AttemptRecord[]> {
    const own = (await this.list()).filter((r) => r.owner === owner);
    if (before === undefined) return own.slice(0, PAGE);
    const at = own.findIndex((r) => r.id === before);
    return at === -1 ? [] : own.slice(at + 1, at + 1 + PAGE);
  }

  /** Every attempt, newest first. */
  async list(): Promise<AttemptRecord[]> {
    if (!fs.existsSync(this.root)) return [];
    const out: AttemptRecord[] = [];
    for (const d of fs.readdirSync(this.root)) {
      const rec = await this.get(d);
      if (rec) out.push(rec);
    }
    const newer = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
    return out.sort((a, b) => newer(a.createdAt, b.createdAt) || newer(a.id, b.id));
  }

  appendEvent(id: string, type: string, data: Record<string, unknown>): Promise<LabEvent> {
    const file = this.eventsFile(id); // validates the id before anything is queued
    const ts = new Date().toISOString();
    const run = async (): Promise<LabEvent> => {
      let seq = this.nextSeq.get(id);
      if (seq === undefined) {
        // Continue numbering after a restart.
        let lines = 0;
        try {
          lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).length;
        } catch {
          /* no log yet */
        }
        seq = lines + 1;
      }
      const event: LabEvent = { seq, ts, type, data };
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.appendFile(file, JSON.stringify(event) + "\n");
      this.nextSeq.set(id, seq + 1);
      return event;
    };
    const prev = this.queues.get(id) ?? Promise.resolve();
    const next = prev.then(run, run);
    this.queues.set(id, next.catch(() => {}));
    return next;
  }

  async readEvents(id: string): Promise<LabEvent[]> {
    await this.queues.get(id);
    try {
      return fs
        .readFileSync(this.eventsFile(id), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  }

  async putSnapshot(id: string, content: string | Buffer): Promise<string> {
    const hash = contentHash(content);
    const dir = path.join(this.meta(id), "snapshots");
    const file = path.join(dir, hash);
    // In one go, so that it is there before a log entry that is added after it.
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, content);
      fs.renameSync(tmp, file);
    }
    return hash;
  }

  async getSnapshot(id: string, hash: string): Promise<Buffer | null> {
    if (!HASH_RE.test(hash)) return null;
    try {
      return fs.readFileSync(path.join(this.meta(id), "snapshots", hash));
    } catch {
      return null;
    }
  }

  private runDir(id: string, run: number): string {
    return path.join(this.meta(id), "runs", String(run));
  }

  /** Counts the folders: a run that was cut short has one too, and its number is not used again. */
  async lastRun(id: string): Promise<number> {
    try {
      return Math.max(0, ...fs.readdirSync(path.join(this.meta(id), "runs")).map(Number).filter(Number.isInteger));
    } catch {
      return 0;
    }
  }

  async putRun(id: string, run: number, { output, result }: StoredRun): Promise<void> {
    const dir = this.runDir(id, run);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "output.log"), output);
    if (result !== null) fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(result));
  }

  async getRun(id: string, run: number): Promise<StoredRun | null> {
    const read = (file: string) => {
      try {
        return fs.readFileSync(path.join(this.runDir(id, run), file), "utf8");
      } catch {
        return null;
      }
    };
    const [output, result] = [read("output.log"), read("result.json")];
    if (output === null && result === null) return null;
    try {
      return { output: output ?? "", result: result === null ? null : JSON.parse(result) };
    } catch {
      return { output: output ?? "", result: null };
    }
  }

  async putReport(id: string, report: unknown, markdown: string): Promise<void> {
    this.putDocument(id, "report", report, markdown);
  }

  async getReport(id: string): Promise<unknown | null> {
    return this.getDocument(id, "report");
  }

  async putNarrative(id: string, narrative: unknown, markdown: string): Promise<void> {
    this.putDocument(id, "narrative", narrative, markdown);
  }

  async getNarrative(id: string): Promise<unknown | null> {
    return this.getDocument(id, "narrative");
  }

  /** meta/<name>.json and meta/<name>.md, each written whole (write, then rename). */
  private putDocument(id: string, name: string, value: unknown, markdown: string): void {
    const dir = this.meta(id);
    fs.mkdirSync(dir, { recursive: true });
    for (const [file, text] of [[`${name}.json`, JSON.stringify(value, null, 2)], [`${name}.md`, markdown]] as const) {
      const target = path.join(dir, file);
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, target);
    }
  }

  private getDocument(id: string, name: string): unknown | null {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.meta(id), `${name}.json`), "utf8"));
    } catch {
      return null;
    }
  }
}
