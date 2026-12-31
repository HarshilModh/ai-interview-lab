import path from "node:path";
import { promisify } from "node:util";
import { gunzip as gunzipCb, gzip as gzipCb } from "node:zlib";
import { ASK_FOR_MS, DatabaseError, whileAway, type Db, type Query } from "./db.js";
import { MAX_STARTING_BYTES } from "../startingFiles.js";
import type { Limits } from "../limits.js";
import { addUse, contentHash, ID_RE, PAGE, type AttemptRecord, RoundGone, type LabEvent, type Store, type StoredRun } from "./Store.js";

const gzip = promisify(gzipCb);
const gunzip = promisify(gunzipCb);

/** How long log entries and file versions are tried again, counted from when they happened. */
const STORE_FOR_MS = 30_000;

/** Text a Postgres `text` or `jsonb` value can hold: neither has a NUL character or half a character. */
const storable = (text: string): string => (text as any).toWellFormed().replaceAll("\0", "\ufffd");
const recordJson = (value: unknown): string => JSON.stringify(value, (_key, v) => (typeof v === "string" ? storable(v) : v));

const PUT_START = "insert into round_start (round, archive) values ($1, $2) on conflict (round) do update set archive = excluded.archive";

/**
 * How much of a round's limit its log and file versions may take. File versions stop first, because the
 * log says how the round was played. At the end of the limit, the kinds of entries that a program could
 * make without end stop too. What scoring needs is always stored.
 */
const VERSIONS_SHARE = 0.75;
const BULK = new Set(["terminal-cmd", "file-open", "paste", "file-save"]);
/** About what an entry takes besides its data. */
const ENTRY_BYTES = 100;

/** Stores rounds in Postgres (see sql/). The folder is only where the server keeps its working copies. */
export class PgStore implements Store {
  /** What is still to be stored, per round, one at a time and in order. */
  private queues = new Map<string, Promise<unknown>>();
  private nextSeq = new Map<string, number>();
  /** Rounds that are deleted or being deleted. */
  private readonly gone = new Set<string>();
  /** When the database last did not answer, or 0 once it did again. */
  private failedAt = 0;

  /** About how many bytes of log and file versions are stored, for rounds that were written to. */
  private stored = new Map<string, number>();

  constructor(private readonly db: Db, private readonly root: string, private readonly limits?: Limits) {}

  attemptDir(id: string): string {
    if (!ID_RE.test(id)) throw new Error(`invalid attempt id: ${id}`);
    return path.join(this.root, id);
  }

  async create(record: AttemptRecord, start?: Buffer): Promise<void> {
    this.attemptDir(record.id); // refuses an id that no store would find again
    const put = (query: Query, rec = record) => query("insert into rounds (id, record) values ($1, $2::jsonb)", [rec.id, recordJson(rec)]);
    if (!start && !this.limits) return void (await put(this.db.query));
    const archive = start && (await gzip(start));
    await this.db.transaction(async (query) => {
      const free = await this.limits?.admit(query, record);
      await put(query, free ? { ...record, noLimits: true } : record);
      if (archive) await query(PUT_START, [record.id, archive]);
    });
    this.limits?.tidyLater(this.db);
    void this.limits?.checkSize(this.db);
  }

  async getStart(id: string): Promise<Buffer | null> {
    if (!ID_RE.test(id)) return null;
    const [row] = await this.ask<{ archive: Uint8Array }>("select archive from round_start where round = $1", [id]);
    return row ? gunzip(row.archive, { maxOutputLength: MAX_STARTING_BYTES }) : null;
  }

  async remove(id: string): Promise<void> {
    if (!ID_RE.test(id)) return;
    await this.retry(() => this.db.transaction(async (query) => {
      const [row] = await query<{ record: AttemptRecord }>("delete from rounds where id = $1 returning record", [id]);
      if (row) await this.limits?.giveBack(query, row.record);
    }), Date.now() + ASK_FOR_MS);
  }

  shut(id: string): () => void {
    this.gone.add(id);
    return () => void this.gone.delete(id);
  }

  isShut(id: string): boolean {
    return this.gone.has(id);
  }

  private notGone(id: string): void {
    if (this.gone.has(id)) throw new RoundGone();
  }

  /** The other tables follow by themselves. */
  async erase(id: string): Promise<void> {
    if (!ID_RE.test(id)) return;
    const goesOn = this.shut(id);
    try {
      await this.queues.get(id); // of what waits there, only the sandbox time is still counted
      await this.ask("delete from rounds where id = $1", [id]);
    } catch (e) {
      goesOn();
      throw e;
    }
    this.nextSeq.delete(id);
    this.stored.delete(id);
  }

  async get(id: string): Promise<AttemptRecord | null> {
    if (!ID_RE.test(id)) return null;
    const [row] = await this.ask<{ record: AttemptRecord }>("select record from rounds where id = $1", [id]);
    return row?.record ?? null;
  }

  async update(id: string, patch: Partial<AttemptRecord>, start?: Buffer): Promise<AttemptRecord> {
    this.notGone(id);
    const { id: _id, owner: _owner, ...fields } = patch;
    const removed = Object.entries(fields).filter(([, v]) => v === undefined).map(([k]) => k);
    // One statement, so that two updates at the same moment both count.
    const change = (query: Query) => query<{ record: AttemptRecord }>(
      "update rounds set record = (record || $2::jsonb) - $3::text[] where id = $1 returning record",
      [id, recordJson(fields), removed],
    );
    const archive = start && (await gzip(start));
    const [row] = !ID_RE.test(id) ? [] : !archive ? await change(this.ask) : await this.retry(() => this.db.transaction(async (query) => {
      const rows = await change(query);
      if (rows.length > 0) await query(PUT_START, [id, archive]);
      return rows;
    }), Date.now() + ASK_FOR_MS);
    if (!row) throw new Error(`attempt not found: ${id}`);
    return row.record;
  }

  /** Queued like the log, because addUse counts only what comes after the last one. */
  async addCloudUse(id: string, kind: "round" | "runs", ran: Parameters<typeof addUse>[1]): Promise<void> {
    if (!ID_RE.test(id)) return;
    await this.enqueue(id, () => this.db.transaction(async (query) => {
      const [row] = await query<{ usage: AttemptRecord["cloudUsage"] | null }>(
        "select record -> 'cloudUsage' as usage from rounds where id = $1 for update", [id],
      );
      // The round was deleted meanwhile. A scored run is told once and whole, so it still counts for everybody.
      if (!row) return void (kind === "runs" && (await this.limits?.ran(query, ran.from, ran.to)));
      const counted = row.usage?.[kind];
      const cloudUsage = { ...row.usage, [kind]: addUse(counted, ran) };
      await query("update rounds set record = record || $2::jsonb where id = $1", [id, recordJson({ cloudUsage })]);
      await this.limits?.ran(query, Math.max(ran.from, counted ? Date.parse(counted.until) : 0), ran.to);
    }), true); // may be told twice, see addUse
    this.limits?.tidyLater(this.db);
  }

  async unfinished(): Promise<AttemptRecord[]> {
    const rows = await this.ask<{ record: AttemptRecord }>("select record from rounds where status <> 'ended' order by created_at desc, id desc");
    return rows.map((r) => r.record);
  }

  async listFor(owner: string, before?: string): Promise<AttemptRecord[]> {
    const rows = await this.ask<{ record: AttemptRecord }>(
      `select record from rounds
       where owner = $1 and ($2::text is null or (created_at, id) < (select created_at, id from rounds where id = $2 and owner = $1))
       order by created_at desc, id desc limit ${PAGE}`,
      [owner, before ?? null],
    );
    return rows.map((r) => r.record);
  }

  /** Queued like the log: a version is stored before the entry that was added after it, also when the database is away. */
  async putSnapshot(id: string, content: string | Buffer): Promise<string> {
    const hash = contentHash(content);
    await this.enqueue(id, async () => {
      const packed = await gzip(content);
      if (!(await this.fits(id, packed.length, VERSIONS_SHARE))) {
        const [known] = await this.db.query("select 1 as yes from round_contents where round = $1 and hash = $2", [id, hash]);
        return known ? undefined : this.noteFull(id);
      }
      const added = await this.db.query("insert into round_contents (round, hash, content) values ($1, $2, $3) on conflict do nothing returning 1 as yes", [id, hash, packed]);
      if (added.length > 0) this.grew(id, packed.length);
    });
    return hash;
  }

  /** Whether that many bytes more are inside the round's limit. */
  private async fits(id: string, bytes: number, share: number): Promise<boolean> {
    if (!this.limits) return true;
    let stored = this.stored.get(id);
    if (stored === undefined) {
      const [{ sum }] = await this.db.query<{ sum: number }>(
        `select ((select coalesce(sum(octet_length(content)), 0) from round_contents where round = $1)
               + (select coalesce(sum(octet_length(data::text) + ${ENTRY_BYTES}), 0) from round_events where round = $1))::float8 as sum`, [id],
      );
      this.stored.set(id, (stored = sum));
    }
    return stored + bytes <= this.limits.settings.roundStorageBytes * share;
  }

  private grew(id: string, bytes: number): void {
    const stored = this.stored.get(id);
    if (stored !== undefined) this.stored.set(id, stored + bytes);
  }

  /** From now on the page and the report say that something is missing. */
  private async noteFull(id: string): Promise<void> {
    await this.db.query(
      "update rounds set record = record || $2::jsonb where id = $1 and record -> 'storageFull' is null", [id, recordJson({ storageFull: new Date().toISOString() })],
    );
  }

  appendEvent(id: string, type: string, data: Record<string, unknown>): Promise<LabEvent> {
    const entry = { ts: new Date().toISOString(), type, data };
    const json = JSON.stringify(data);
    const bytes = Buffer.byteLength(json) + ENTRY_BYTES;
    return this.enqueue(id, async () => {
      if (BULK.has(type) && !(await this.fits(id, bytes, 1))) {
        await this.noteFull(id);
        return { seq: 0, ...entry }; // nobody asks for the number of one of these
      }
      const seq = await this.insertEntry(id, entry, json);
      this.grew(id, bytes);
      return { seq, ...entry };
    });
  }

  /**
   * Do one thing after another for a round. While the database does not answer, each is tried again in
   * its place in the queue, so the order stays right.
   */
  private enqueue<T>(id: string, work: () => Promise<T>, evenGone = false): Promise<T> {
    this.attemptDir(id); // validates the id before anything is queued
    const at = Date.now();
    const run = () => {
      // It waited behind others that could not be stored for longer than it may be tried itself.
      if (Date.now() >= at + STORE_FOR_MS && this.failedAt > at) throw new DatabaseError(true);
      return this.retry(async () => {
        if (!evenGone) this.notGone(id);
        return work();
      }, at + STORE_FOR_MS);
    };
    const prev = this.queues.get(id) ?? Promise.resolve();
    const next = prev.then(run);
    const settled: Promise<void> = next.then(() => {}, () => {}).then(() => {
      if (this.queues.get(id) === settled) this.queues.delete(id);
    });
    this.queues.set(id, settled);
    return next;
  }

  /** Wait until nothing is left to be stored. This ends, because each thing is given up in the end. */
  async flush(): Promise<void> {
    while (this.queues.size > 0) await Promise.all(this.queues.values());
  }

  private retry<T>(work: () => Promise<T>, until: number): Promise<T> {
    return whileAway(work, until, (at) => { this.failedAt = at; });
  }

  /** One statement that may be sent twice: a short interruption is waited out, so that nobody notices it. */
  private ask: Query = (sql, values) => this.retry(() => this.db.query(sql, values) as Promise<any>, Date.now() + ASK_FOR_MS);

  private async insertEntry(id: string, { ts, type }: Omit<LabEvent, "seq">, json: string): Promise<number> {
    for (;;) {
      let seq = this.nextSeq.get(id);
      if (seq === undefined) {
        const [{ last }] = await this.db.query<{ last: number }>("select coalesce(max(seq), 0)::int as last from round_events where round = $1", [id]);
        seq = last + 1;
        // Remembered before the attempt: if only the answer gets lost, the next try must use the same number.
        this.nextSeq.set(id, seq);
      }
      const added = await this.db.query(
        "insert into round_events (round, seq, ts, type, data) values ($1, $2, $3, $4, $5::json) on conflict do nothing returning seq",
        [id, seq, ts, type, json],
      );
      if (added.length === 0) {
        // The number is taken: by this same entry, when it was stored and only the answer got lost, or by another one.
        const [same] = await this.db.query(
          "select 1 as yes from round_events where round = $1 and seq = $2 and ts = $3 and type = $4 and data::text = $5", [id, seq, ts, type, json],
        );
        if (!same) {
          this.nextSeq.delete(id);
          continue;
        }
      }
      this.nextSeq.set(id, seq + 1);
      return seq;
    }
  }

  async readEvents(id: string): Promise<LabEvent[]> {
    if (!ID_RE.test(id)) return [];
    await this.queues.get(id);
    const rows = await this.ask<Omit<LabEvent, "ts"> & { ts: Date }>("select seq, ts, type, data from round_events where round = $1 order by seq", [id]);
    return rows.map((r) => ({ ...r, ts: r.ts.toISOString() }));
  }

  async getSnapshot(id: string, hash: string): Promise<Buffer | null> {
    if (!ID_RE.test(id) || !/^[a-f0-9]{64}$/.test(hash)) return null;
    const [row] = await this.ask<{ content: Uint8Array }>("select content from round_contents where round = $1 and hash = $2", [id, hash]);
    return row ? gunzip(row.content) : null;
  }

  async lastRun(id: string): Promise<number> {
    if (!ID_RE.test(id)) return 0;
    const [{ last }] = await this.ask<{ last: number }>("select coalesce(max(run), 0)::int as last from round_runs where round = $1", [id]);
    return last;
  }

  async putRun(id: string, run: number, { output, result }: StoredRun): Promise<void> {
    this.notGone(id);
    await this.ask(
      `insert into round_runs (round, run, output, result) values ($1, $2, $3, $4::json)
       on conflict (round, run) do update set output = excluded.output, result = excluded.result`,
      [id, run, await gzip(output), result === null ? null : JSON.stringify(result)],
    );
  }

  async getRun(id: string, run: number): Promise<StoredRun | null> {
    if (!ID_RE.test(id)) return null;
    const [row] = await this.ask<{ output: Uint8Array; result: unknown }>("select output, result from round_runs where round = $1 and run = $2", [id, run]);
    return row ? { output: (await gunzip(row.output)).toString("utf8"), result: row.result } : null;
  }

  putReport = (id: string, report: unknown, markdown: string) => this.putDocument(id, "report", report, markdown);
  getReport = (id: string) => this.getDocument(id, "report");
  putNarrative = (id: string, narrative: unknown, markdown: string) => this.putDocument(id, "narrative", narrative, markdown);
  getNarrative = (id: string) => this.getDocument(id, "narrative");

  private async putDocument(id: string, kind: string, value: unknown, markdown: string): Promise<void> {
    this.notGone(id);
    await this.ask(
      `insert into round_documents (round, kind, content, markdown) values ($1, $2, $3::json, $4)
       on conflict (round, kind) do update set content = excluded.content, markdown = excluded.markdown`,
      [id, kind, JSON.stringify(value), storable(markdown)],
    );
  }

  private async getDocument(id: string, kind: string): Promise<unknown | null> {
    if (!ID_RE.test(id)) return null;
    const [row] = await this.ask<{ content: unknown }>("select content from round_documents where round = $1 and kind = $2", [id, kind]);
    return row?.content ?? null;
  }
}
