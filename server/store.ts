// Data access: generic CRUD over every collection, recurring-item completion,
// an append-only activity log with before/after snapshots, and batch undo.

import crypto from "node:crypto";
import type { DB } from "./db.ts";
import { COLLECTION_MAP, COLLECTIONS, type ActivityEntry, type RecordItem } from "../shared/schema.ts";
import { addMonths, advance, isISODate, todayIn } from "../shared/dates.ts";
import { config } from "./config.ts";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Ctx {
  source: string; // web | api | jarvis | import | system
  actor?: string | null;
  batchId?: string;
}

interface Row {
  id: string;
  collection: string;
  title: string;
  done: number;
  done_at: string | null;
  last_done: string | null;
  due_date: string | null;
  comment: string;
  data: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

const COLUMN_FIELDS = new Set(["title", "done", "done_at", "last_done", "due_date", "comment"]);
const READONLY = new Set(["id", "collection", "created_at", "updated_at", "deleted_at", "history"]);

export const newId = () => crypto.randomBytes(9).toString("base64url");
export const newBatch = () => crypto.randomBytes(8).toString("hex");
const now = () => new Date().toISOString();

function rowToRecord(r: Row): RecordItem {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(r.data || "{}");
  } catch {
    /* ignore corrupt json */
  }
  return {
    ...data,
    id: r.id,
    collection: r.collection,
    title: r.title,
    done: !!r.done,
    done_at: r.done_at,
    last_done: r.last_done,
    due_date: r.due_date,
    comment: r.comment,
    created_at: r.created_at,
    updated_at: r.updated_at,
    ...(r.deleted_at ? { deleted_at: r.deleted_at } : {}),
  };
}

function coerce(collection: string, key: string, value: unknown): unknown {
  const def = COLLECTION_MAP[collection]?.fields.find((f) => f.name === key);
  if (value === null || value === undefined) return null;
  if (!def) return value;
  switch (def.type) {
    case "number":
    case "money": {
      if (value === "") return null;
      const n = typeof value === "number" ? value : parseFloat(String(value).replace(/[$,]/g, ""));
      if (!Number.isFinite(n)) throw new HttpError(400, `${key} must be a number`);
      return n;
    }
    case "bool":
      return value === true || value === "true" || value === 1 || value === "1" || value === "on";
    case "date":
      if (value === "") return null;
      if (!isISODate(value)) throw new HttpError(400, `${key} must be YYYY-MM-DD`);
      return value;
    case "select":
      if (def.options && !def.options.includes(String(value)) && !/^every:\d+:(days|weeks|months)$/.test(String(value)))
        throw new HttpError(400, `${key} must be one of: ${def.options.join(", ")}`);
      return String(value);
    default:
      return typeof value === "string" ? value : String(value);
  }
}

export class Store {
  constructor(public db: DB) {}

  today() {
    return todayIn(config.timezone);
  }

  assertCollection(collection: string) {
    if (!COLLECTION_MAP[collection]) throw new HttpError(404, `Unknown collection "${collection}"`);
  }

  // ── reads ────────────────────────────────────────────────────────────────
  private rawGet(id: string): Row | undefined {
    return this.db.prepare("SELECT * FROM records WHERE id = ?").get(id) as Row | undefined;
  }

  get(collection: string, id: string): RecordItem {
    const row = this.rawGet(id);
    if (!row || row.deleted_at || row.collection !== collection) throw new HttpError(404, "Not found");
    return rowToRecord(row);
  }

  findById(id: string): RecordItem | null {
    const row = this.rawGet(id);
    return row && !row.deleted_at ? rowToRecord(row) : null;
  }

  list(collection: string, opts: { includeDone?: boolean; q?: string; dueBefore?: string; limit?: number } = {}): RecordItem[] {
    this.assertCollection(collection);
    let sql = "SELECT * FROM records WHERE collection = ? AND deleted_at IS NULL";
    const args: unknown[] = [collection];
    if (opts.includeDone === false) sql += " AND done = 0";
    if (opts.q) {
      sql += " AND (title LIKE ? OR comment LIKE ? OR data LIKE ?)";
      const like = `%${opts.q}%`;
      args.push(like, like, like);
    }
    if (opts.dueBefore) {
      sql += " AND due_date IS NOT NULL AND due_date <= ?";
      args.push(opts.dueBefore);
    }
    sql += " ORDER BY COALESCE(due_date, '9999-12-31'), created_at";
    if (opts.limit) sql += ` LIMIT ${Math.max(1, Math.min(5000, opts.limit | 0))}`;
    return (this.db.prepare(sql).all(...args) as Row[]).map(rowToRecord);
  }

  all(): Record<string, RecordItem[]> {
    const out: Record<string, RecordItem[]> = Object.fromEntries(COLLECTIONS.map((c) => [c.key, []]));
    const rows = this.db
      .prepare("SELECT * FROM records WHERE deleted_at IS NULL ORDER BY COALESCE(due_date, '9999-12-31'), created_at")
      .all() as Row[];
    for (const r of rows) (out[r.collection] ??= []).push(rowToRecord(r));
    return out;
  }

  /** Most recent change per collection, including deletions (for "last updated" stamps). */
  lastUpdated(): Record<string, string | null> {
    const rows = this.db
      .prepare("SELECT collection, MAX(COALESCE(deleted_at, updated_at)) AS ts FROM records GROUP BY collection")
      .all() as { collection: string; ts: string }[];
    const undo = this.db
      .prepare("SELECT collection, MAX(undone_at) AS ts FROM activity WHERE undone_at IS NOT NULL GROUP BY collection")
      .all() as { collection: string; ts: string }[];
    const out: Record<string, string | null> = Object.fromEntries(COLLECTIONS.map((c) => [c.key, null]));
    for (const r of [...rows, ...undo]) if (r.collection && (!out[r.collection] || r.ts > out[r.collection]!)) out[r.collection] = r.ts;
    return out;
  }

  // ── writes ───────────────────────────────────────────────────────────────
  private write(rec: RecordItem, deletedAt: string | null = null) {
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (COLUMN_FIELDS.has(k) || READONLY.has(k)) continue;
      data[k] = v;
    }
    this.db
      .prepare(
        `INSERT INTO records (id, collection, title, done, done_at, last_done, due_date, comment, data, created_at, updated_at, deleted_at)
         VALUES (@id, @collection, @title, @done, @done_at, @last_done, @due_date, @comment, @data, @created_at, @updated_at, @deleted_at)
         ON CONFLICT(id) DO UPDATE SET collection=@collection, title=@title, done=@done, done_at=@done_at, last_done=@last_done,
           due_date=@due_date, comment=@comment, data=@data, updated_at=@updated_at, deleted_at=@deleted_at`,
      )
      .run({
        id: rec.id,
        collection: rec.collection,
        title: rec.title ?? "",
        done: rec.done ? 1 : 0,
        done_at: rec.done_at ?? null,
        last_done: rec.last_done ?? null,
        due_date: rec.due_date ?? null,
        comment: rec.comment ?? "",
        data: JSON.stringify(data),
        created_at: rec.created_at,
        updated_at: rec.updated_at,
        deleted_at: deletedAt,
      });
  }

  private applyFields(collection: string, base: RecordItem, fields: Record<string, unknown>): RecordItem {
    const next: RecordItem = { ...base };
    for (const [k, raw] of Object.entries(fields)) {
      if (READONLY.has(k)) continue;
      if (k === "title" || k === "comment") next[k] = raw == null ? "" : String(raw);
      else if (k === "done") next.done = raw === true || raw === "true" || raw === 1;
      else if (k === "due_date" || k === "last_done") {
        if (raw === null || raw === "") next[k] = null;
        else if (!isISODate(raw)) throw new HttpError(400, `${k} must be YYYY-MM-DD`);
        else next[k] = raw;
      } else if (k === "done_at") next.done_at = raw == null ? null : String(raw);
      else next[k] = coerce(collection, k, raw);
    }
    if (next.done && !base.done && !next.done_at) next.done_at = now();
    if (!next.done) next.done_at = null;
    return next;
  }

  log(ctx: Ctx, action: string, collection: string | null, recordId: string | null, summary: string, before: unknown, after: unknown) {
    this.db
      .prepare(
        `INSERT INTO activity (batch_id, ts, source, actor, action, collection, record_id, summary, before_json, after_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ctx.batchId ?? newBatch(),
        now(),
        ctx.source,
        ctx.actor ?? null,
        action,
        collection,
        recordId,
        summary,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null,
      );
  }

  private withBatch<T>(ctx: Ctx, fn: (c: Ctx) => T): T {
    const c = { ...ctx, batchId: ctx.batchId ?? newBatch() };
    return this.db.transaction(() => fn(c))();
  }

  create(collection: string, fields: Record<string, unknown>, ctx: Ctx): RecordItem {
    this.assertCollection(collection);
    const def = COLLECTION_MAP[collection];
    return this.withBatch(ctx, (c) => {
      const ts = now();
      const base: RecordItem = {
        id: typeof fields.id === "string" && /^[\w-]{4,64}$/.test(fields.id) ? fields.id : newId(),
        collection,
        title: "",
        done: false,
        done_at: null,
        last_done: null,
        due_date: null,
        comment: "",
        created_at: ts,
        updated_at: ts,
      };
      for (const f of def.fields) if (f.default !== undefined) base[f.name] = f.default;
      if (typeof fields.id === "string" && this.rawGet(base.id)) throw new HttpError(409, `id ${base.id} already exists`);
      const rec = this.applyFields(collection, base, fields);
      if (!rec.title) rec.title = defaultTitle(collection, rec);
      if (collection === "maintenance") fillMaintenanceDue(rec);
      this.write(rec);
      this.log(c, "create", collection, rec.id, `Added ${def.singular} "${rec.title}"`, null, rec);
      return rec;
    });
  }

  update(collection: string, id: string, fields: Record<string, unknown>, ctx: Ctx): RecordItem {
    const before = this.get(collection, id);
    return this.withBatch(ctx, (c) => {
      const rec = this.applyFields(collection, before, fields);
      rec.updated_at = now();
      if (collection === "vehicles" && fields.mileage !== undefined && fields.mileage_date === undefined) rec.mileage_date = this.today();
      this.write(rec);
      const changed = Object.keys(fields).filter((k) => !READONLY.has(k) && JSON.stringify(before[k]) !== JSON.stringify(rec[k]));
      this.log(c, "update", collection, id, `Updated "${rec.title}"${changed.length ? ` (${changed.join(", ")})` : ""}`, before, rec);
      return rec;
    });
  }

  remove(collection: string, id: string, ctx: Ctx): RecordItem {
    const before = this.get(collection, id);
    return this.withBatch(ctx, (c) => {
      const ts = now();
      this.write({ ...before, updated_at: ts }, ts);
      this.log(c, "delete", collection, id, `Deleted ${COLLECTION_MAP[collection].singular} "${before.title}"`, before, null);
      return before;
    });
  }

  /**
   * Mark done / paid. Recurring items record last_done and roll their due date forward;
   * one-off items flip done=true. Extras: amount (bills/debts), mileage + cost (maintenance), date.
   */
  complete(collection: string, id: string, opts: { amount?: unknown; mileage?: unknown; cost?: unknown; date?: unknown; note?: unknown }, ctx: Ctx) {
    const def = COLLECTION_MAP[collection];
    if (!def) throw new HttpError(404, "Unknown collection");
    if (def.log) throw new HttpError(400, `${def.label} entries have no done state`);
    const before = this.get(collection, id);
    const today = this.today();
    const date = isISODate(opts.date) ? opts.date : today;

    return this.withBatch(ctx, (c) => {
      const rec: RecordItem = { ...before, updated_at: now() };
      const rule = String(rec.recurrence ?? def.recurring?.defaultRule ?? "none");
      let summary = `${def.doneVerb || "Completed"}: "${rec.title}"`;

      if (collection === "maintenance") {
        const vehicle = rec.vehicle_id ? this.findById(String(rec.vehicle_id)) : null;
        const mileage = opts.mileage != null && opts.mileage !== "" ? Number(opts.mileage) : vehicle?.mileage != null ? Number(vehicle.mileage) : null;
        rec.last_done = date;
        rec.last_date = date;
        if (mileage !== null && Number.isFinite(mileage)) rec.last_mileage = mileage;
        rec.due_date = rec.interval_months ? addMonths(date, Number(rec.interval_months)) : null;
        rec.due_mileage = rec.interval_miles && rec.last_mileage != null ? Number(rec.last_mileage) + Number(rec.interval_miles) : null;
        rec.done = false;
        rec.done_at = null;
        this.create(
          "service_log",
          {
            title: rec.title,
            due_date: date,
            vehicle_id: rec.vehicle_id ?? null,
            kind: rec.kind ?? null,
            mileage: rec.last_mileage ?? null,
            cost: opts.cost ?? null,
            comment: opts.note ? String(opts.note) : "",
          },
          c,
        );
        if (vehicle && mileage !== null && Number.isFinite(mileage) && mileage > Number(vehicle.mileage ?? 0)) {
          this.update("vehicles", vehicle.id, { mileage, mileage_date: date }, c);
        }
        summary = `Serviced "${rec.title}"${mileage ? ` at ${mileage.toLocaleString()} mi` : ""}`;
      } else if (def.recurring && rule !== "none") {
        const from = def.recurring.from === "due" && rec.due_date ? rec.due_date : date;
        rec.last_done = date;
        rec.due_date = advance(from, rule) ?? rec.due_date;
        rec.done = false;
        rec.done_at = null;
        summary += ` · next ${rec.due_date}`;
      } else {
        rec.done = true;
        rec.done_at = now();
        rec.last_done = date;
      }

      if (collection === "bills" || collection === "debts") {
        const amount = opts.amount != null && opts.amount !== "" ? Number(opts.amount) : Number(rec.amount ?? rec.min_payment ?? NaN);
        if (Number.isFinite(amount)) {
          rec.last_paid_amount = amount;
          summary += ` ($${amount.toFixed(2)})`;
        }
        if (collection === "debts" && opts.amount != null && Number.isFinite(Number(opts.amount)) && rec.balance != null) {
          rec.balance = Math.max(0, Math.round((Number(rec.balance) - Number(opts.amount)) * 100) / 100);
        }
      }
      if (opts.note) rec.comment = [rec.comment, String(opts.note)].filter(Boolean).join("\n");

      this.write(rec);
      this.log(c, "complete", collection, id, summary, before, rec);
      return rec;
    });
  }

  /** Reverse the latest completion of a record (or simply clear done for one-off items). */
  uncomplete(collection: string, id: string, ctx: Ctx) {
    this.get(collection, id); // 404 if missing
    const last = this.db
      .prepare("SELECT batch_id FROM activity WHERE record_id = ? AND action = 'complete' AND undone_at IS NULL ORDER BY id DESC LIMIT 1")
      .get(id) as { batch_id: string } | undefined;
    if (last) {
      this.undoBatch(last.batch_id, ctx);
      return this.get(collection, id);
    }
    return this.update(collection, id, { done: false }, ctx);
  }

  // ── activity & undo ──────────────────────────────────────────────────────
  activity(opts: { limit?: number; collection?: string; recordId?: string; before?: number } = {}): ActivityEntry[] {
    let sql = "SELECT * FROM activity WHERE 1=1";
    const args: unknown[] = [];
    if (opts.collection) {
      sql += " AND collection = ?";
      args.push(opts.collection);
    }
    if (opts.recordId) {
      sql += " AND record_id = ?";
      args.push(opts.recordId);
    }
    if (opts.before) {
      sql += " AND id < ?";
      args.push(opts.before);
    }
    sql += ` ORDER BY id DESC LIMIT ${Math.max(1, Math.min(1000, opts.limit ?? 100))}`;
    return (this.db.prepare(sql).all(...args) as (ActivityEntry & { before_json: string | null; after_json: string | null })[]).map(
      ({ before_json, after_json, ...a }) => ({
        ...a,
        before: before_json ? JSON.parse(before_json) : null,
        after: after_json ? JSON.parse(after_json) : null,
      }),
    );
  }

  undoBatch(batchId: string, ctx: Ctx): { undone: number; summary: string } {
    const entries = this.db
      .prepare("SELECT * FROM activity WHERE batch_id = ? AND undone_at IS NULL AND action != 'undo' ORDER BY id DESC")
      .all(batchId) as { id: number; record_id: string | null; collection: string | null; before_json: string | null; summary: string }[];
    if (!entries.length) throw new HttpError(404, "Nothing to undo");
    return this.withBatch({ ...ctx, batchId: undefined }, (c) => {
      const ts = now();
      for (const e of entries) {
        if (!e.record_id) continue;
        const current = this.rawGet(e.record_id);
        const currentRec = current ? rowToRecord(current) : null;
        if (e.before_json) {
          const before = JSON.parse(e.before_json) as RecordItem;
          this.write({ ...before, updated_at: ts }, null);
        } else if (current) {
          this.write({ ...rowToRecord(current), updated_at: ts }, ts); // undo a create = soft delete
        }
        this.db.prepare("UPDATE activity SET undone_at = ? WHERE id = ?").run(ts, e.id);
        this.log(c, "undo", e.collection, e.record_id, `Undid: ${e.summary}`, currentRec, e.before_json ? JSON.parse(e.before_json) : null);
      }
      return { undone: entries.length, summary: entries.map((e) => e.summary).join("; ") };
    });
  }

  undoActivity(id: number, ctx: Ctx) {
    const row = this.db.prepare("SELECT batch_id FROM activity WHERE id = ?").get(id) as { batch_id: string } | undefined;
    if (!row) throw new HttpError(404, "Activity not found");
    return this.undoBatch(row.batch_id, ctx);
  }

  // ── bulk ─────────────────────────────────────────────────────────────────
  exportAll(includeActivity = false) {
    return {
      app: "command-center",
      version: 1,
      exported_at: now(),
      timezone: config.timezone,
      collections: this.all(),
      ...(includeActivity ? { activity: this.activity({ limit: 1000 }) } : {}),
    };
  }

  /**
   * Import { collections: { bills: [...], ... } } (same shape as export). Records with an
   * existing id are updated, others created. mode "replace" first deletes the listed collections.
   */
  importAll(payload: unknown, ctx: Ctx, mode: "merge" | "replace" = "merge") {
    const body = payload as { collections?: Record<string, unknown>; mode?: string } | null;
    const cols = body?.collections ?? (body as Record<string, unknown> | null);
    if (!cols || typeof cols !== "object") throw new HttpError(400, "Expected { collections: { <name>: [records] } }");
    const stats: Record<string, { created: number; updated: number; deleted: number }> = {};
    return this.withBatch({ ...ctx, source: ctx.source }, (c) => {
      for (const [collection, list] of Object.entries(cols)) {
        if (!COLLECTION_MAP[collection]) continue;
        if (!Array.isArray(list)) throw new HttpError(400, `${collection} must be an array`);
        const s = (stats[collection] = { created: 0, updated: 0, deleted: 0 });
        if (mode === "replace") {
          for (const r of this.list(collection)) {
            this.remove(collection, r.id, c);
            s.deleted++;
          }
        }
        for (const item of list) {
          if (!item || typeof item !== "object") continue;
          const fields = { ...(item as Record<string, unknown>) };
          const id = typeof fields.id === "string" ? fields.id : null;
          const existing = id ? this.rawGet(id) : undefined;
          if (existing && !existing.deleted_at && existing.collection === collection) {
            delete fields.id;
            this.update(collection, id!, fields, c);
            s.updated++;
          } else {
            if (existing) delete fields.id; // id collides with another collection or a deleted row
            this.create(collection, fields, c);
            s.created++;
          }
        }
      }
      return { batch_id: c.batchId, stats };
    });
  }
}

function defaultTitle(collection: string, r: RecordItem): string {
  if (collection === "shifts") return `${String(r.shift_type ?? "day").replace(/^./, (s) => s.toUpperCase())} shift`;
  if (collection === "weigh_ins") return r.weight ? `${r.weight} lb` : "Weigh-in";
  if (collection === "fitness_tests") return "Fitness test";
  return COLLECTION_MAP[collection].singular.replace(/^./, (s) => s.toUpperCase());
}

function fillMaintenanceDue(r: RecordItem) {
  if (!r.due_date && r.last_date && r.interval_months) r.due_date = addMonths(String(r.last_date), Number(r.interval_months));
  if (r.due_mileage == null && r.last_mileage != null && r.interval_miles) r.due_mileage = Number(r.last_mileage) + Number(r.interval_miles);
}
