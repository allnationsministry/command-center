// "Jarvis": natural-language command bar. Uses Grok (xAI) or Claude with tools that act on the
// store, whichever key is configured (Grok first); falls back to a small rule-based parser.

import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.ts";
import { HttpError, newBatch, type Ctx, type Store } from "./store.ts";
import { COLLECTION_MAP, COLLECTIONS, type RecordItem } from "../shared/schema.ts";
import { addDays, friendlyDate, parseLooseDate, startOfWeek, weekday } from "../shared/dates.ts";
import { buildSummary, dueBetween, money } from "../shared/logic.ts";

export interface JarvisResult {
  reply: string;
  batch_id: string | null;
  changes: { action: string; collection: string; id: string; title: string }[];
  engine: "grok" | "claude" | "rules";
}

const LOG_COLLECTIONS = new Set(["weigh_ins", "fitness_tests", "service_log"]);

// ── Claude-powered engine ────────────────────────────────────────────────────
const SCHEMA_DOC = COLLECTIONS.map((c) => {
  const fields = c.fields
    .map((f) => `${f.name}:${f.type}${f.options ? `(${f.options.join("|")})` : ""}${f.ref ? `->${f.ref}` : ""}`)
    .join(", ");
  return `- ${c.key} (${c.label}; due_date = ${c.dueLabel ?? "unused"}${c.recurring ? "; recurring: completing rolls due_date forward" : ""}${c.log ? "; log entries, due_date is the entry date" : ""}): ${fields}`;
}).join("\n");

const SYSTEM = `You are Jarvis, the command bar of a private personal command center for one user.
Turn the user's short command into changes to their data using the tools, then reply with ONE short line (max ~25 words) confirming what you did or answering the question. No markdown, no lists unless they asked a question that needs a few items (then use "; " separators on one line).

Every record has: id, title, done (bool), due_date (YYYY-MM-DD), comment, last_done. Collections and their extra fields:
${SCHEMA_DOC}

Rules:
- "paid X" → complete_record on the matching bill or debt (pass amount if stated). "cleaned/did/finished X" → complete_record on the matching chore, checklist item, task or priority.
- "add X <date>" → create_record in the most fitting collection (car service words → maintenance if a vehicle exists, otherwise events with kind reminder; appointments/plans → events; to-dos → tasks; money owed on a schedule → bills).
- Weight like "weighed 182" → create weigh_ins with due_date today. Mileage updates → update the vehicle's mileage.
- Use ids from the snapshot; call list_records when you need something not in the snapshot. Resolve relative dates against today's date given in the message.
- If a command is ambiguous between several records, pick the clearly best match; if none fits, say so instead of guessing.
- Never delete unless the user explicitly asks to delete/remove.`;

interface ToolDef {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: boolean };
}

const tools: ToolDef[] = [
  {
    name: "list_records",
    description: "List records in a collection (open items by default).",
    input_schema: {
      type: "object",
      properties: {
        collection: { type: "string", enum: COLLECTIONS.map((c) => c.key) },
        include_done: { type: "boolean" },
        query: { type: "string", description: "Optional text filter" },
      },
      required: ["collection"],
      additionalProperties: false,
    },
  },
  {
    name: "create_record",
    description: "Create a record. fields may include title, due_date, comment and any collection field.",
    input_schema: {
      type: "object",
      properties: {
        collection: { type: "string", enum: COLLECTIONS.map((c) => c.key) },
        fields: { type: "object", additionalProperties: true },
      },
      required: ["collection", "fields"],
      additionalProperties: false,
    },
  },
  {
    name: "update_record",
    description: "Update fields of an existing record.",
    input_schema: {
      type: "object",
      properties: {
        collection: { type: "string", enum: COLLECTIONS.map((c) => c.key) },
        id: { type: "string" },
        fields: { type: "object", additionalProperties: true },
      },
      required: ["collection", "id", "fields"],
      additionalProperties: false,
    },
  },
  {
    name: "complete_record",
    description:
      "Mark a record done/paid. Recurring items (bills, debts, chores, checklist, paydays, maintenance) roll their due date forward. Optional amount (payments), mileage and cost (car service), date (YYYY-MM-DD, default today), note.",
    input_schema: {
      type: "object",
      properties: {
        collection: { type: "string", enum: COLLECTIONS.map((c) => c.key) },
        id: { type: "string" },
        amount: { type: "number" },
        mileage: { type: "number" },
        cost: { type: "number" },
        date: { type: "string" },
        note: { type: "string" },
      },
      required: ["collection", "id"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_record",
    description: "Delete a record. Only when the user explicitly asks to delete or remove something.",
    input_schema: {
      type: "object",
      properties: { collection: { type: "string", enum: COLLECTIONS.map((c) => c.key) }, id: { type: "string" } },
      required: ["collection", "id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_summary",
    description: "Today's brief: shift, priorities, bills due in 7 days, reminders, chores, tasks, cash flow to payday.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
];

function compact(r: RecordItem) {
  const def = COLLECTION_MAP[r.collection];
  const out: Record<string, unknown> = { id: r.id, title: r.title };
  if (r.due_date) out.due = r.due_date;
  if (r.done) out.done = true;
  if (r.last_done) out.last_done = r.last_done;
  for (const f of def?.fields ?? []) if (r[f.name] !== undefined && r[f.name] !== null && r[f.name] !== "") out[f.name] = r[f.name];
  return out;
}

function snapshot(store: Store): string {
  const all = store.all();
  const lines: string[] = [];
  for (const c of COLLECTIONS) {
    let list = all[c.key] ?? [];
    if (LOG_COLLECTIONS.has(c.key)) list = list.slice(-3);
    else list = list.filter((r) => !r.done).slice(0, 60);
    if (c.key === "shifts") {
      const t = store.today();
      list = list.filter((r) => r.due_date && r.due_date >= addDays(t, -1) && r.due_date <= addDays(t, 14));
    }
    if (list.length) lines.push(`${c.key}: ${JSON.stringify(list.map(compact))}`);
  }
  return lines.join("\n") || "(no data yet)";
}

function systemPrompt() {
  const persona = config.jarvisInstructions.trim();
  return persona
    ? `${SYSTEM}\n\nPersonality and style the owner chose for you (follow it for tone; the rules above still apply):\n${persona.slice(0, 4000)}`
    : SYSTEM;
}

function userTurn(store: Store, text: string) {
  const today = store.today();
  const dayName = new Date(today + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  return `Today is ${dayName} ${today} (${config.timezone}).\n\nCurrent data snapshot:\n${snapshot(store)}\n\nCommand: ${text}`;
}

/** Runs tool calls against the store and records what changed, as one undoable batch. */
function makeExecutor(store: Store, ctx: Ctx) {
  const batchId = newBatch();
  const c: Ctx = { ...ctx, batchId };
  const changes: JarvisResult["changes"] = [];
  const exec = (name: string, input: Record<string, unknown>): unknown => {
    const col = String(input.collection ?? "");
    switch (name) {
      case "list_records":
        return store
          .list(col, { includeDone: !!input.include_done, q: input.query ? String(input.query) : undefined })
          .filter((r) => input.include_done || !r.done)
          .slice(0, 100)
          .map(compact);
      case "create_record": {
        const r = store.create(col, (input.fields ?? {}) as Record<string, unknown>, c);
        changes.push({ action: "create", collection: col, id: r.id, title: r.title });
        return compact(r);
      }
      case "update_record": {
        const r = store.update(col, String(input.id), (input.fields ?? {}) as Record<string, unknown>, c);
        changes.push({ action: "update", collection: col, id: r.id, title: r.title });
        return compact(r);
      }
      case "complete_record": {
        const r = store.complete(col, String(input.id), input, c);
        changes.push({ action: "complete", collection: col, id: r.id, title: r.title });
        return compact(r);
      }
      case "delete_record": {
        const r = store.remove(col, String(input.id), c);
        changes.push({ action: "delete", collection: col, id: r.id, title: r.title });
        return { deleted: r.id };
      }
      case "get_summary":
        return buildSummary(store.all(), store.today()).brief;
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  };
  /** Runs a call and returns the JSON (or error text) to hand back to the model. */
  const run = (name: string, input: unknown): { output: string; error: boolean } => {
    try {
      return { output: JSON.stringify(exec(name, (input ?? {}) as Record<string, unknown>)), error: false };
    } catch (e) {
      return { output: `Error: ${(e as Error).message}`, error: true };
    }
  };
  return { run, changes, batchId };
}

const finish = (reply: string, x: ReturnType<typeof makeExecutor>, engine: JarvisResult["engine"]): JarvisResult => ({
  reply: reply || (x.changes.length ? "Done." : "I didn't catch that."),
  batch_id: x.changes.length ? x.batchId : null,
  changes: x.changes,
  engine,
});

// ── Grok (xAI Responses API) ─────────────────────────────────────────────────
interface GrokItem {
  type: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: { type: string; text?: string }[];
}

async function runGrok(store: Store, text: string, ctx: Ctx): Promise<JarvisResult> {
  const x = makeExecutor(store, ctx);
  const grokTools = tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.input_schema }));
  let body: Record<string, unknown> = {
    model: config.xaiModel,
    input: [
      { role: "system", content: systemPrompt() },
      { role: "user", content: userTurn(store, text) },
    ],
    tools: grokTools,
  };
  let reply = "";
  for (let turn = 0; turn < 8; turn++) {
    const r = await fetch("https://api.x.ai/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.xaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`xAI ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const res = (await r.json()) as { id: string; output?: GrokItem[] };
    const output = res.output ?? [];
    const said = output
      .filter((i) => i.type === "message")
      .flatMap((i) => i.content ?? [])
      .map((c) => c.text ?? "")
      .join(" ")
      .trim();
    if (said) reply = said;
    const calls = output.filter((i) => i.type === "function_call");
    if (!calls.length) break;
    const results = calls.map((call) => {
      let args: unknown = {};
      try {
        args = JSON.parse(call.arguments || "{}");
      } catch {
        return { type: "function_call_output", call_id: call.call_id, output: "Error: arguments were not valid JSON" };
      }
      return { type: "function_call_output", call_id: call.call_id, output: x.run(call.name ?? "", args).output };
    });
    body = { model: config.xaiModel, previous_response_id: res.id, input: results, tools: grokTools };
  }
  return finish(reply, x, "grok");
}

// ── Claude ───────────────────────────────────────────────────────────────────
async function runClaude(store: Store, text: string, ctx: Ctx): Promise<JarvisResult> {
  const client = new Anthropic({ apiKey: config.anthropicKey });
  const x = makeExecutor(store, ctx);
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: userTurn(store, text) }];

  let reply = "";
  for (let turn = 0; turn < 8; turn++) {
    const response = await client.beta.messages.create({
      model: config.anthropicModel,
      max_tokens: 4096,
      system: [{ type: "text", text: systemPrompt(), cache_control: { type: "ephemeral" } }],
      tools: tools as Anthropic.Beta.BetaTool[],
      messages,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });

    if (response.stop_reason === "refusal") {
      reply = "I can't help with that one.";
      break;
    }
    messages.push({ role: "assistant", content: response.content });
    const toolUses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join(" ")
      .trim();
    if (text) reply = text;
    if (response.stop_reason !== "tool_use" || !toolUses.length) break;

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = toolUses.map((tu) => {
      const out = x.run(tu.name, tu.input);
      return { type: "tool_result", tool_use_id: tu.id, content: out.output, ...(out.error ? { is_error: true } : {}) };
    });
    messages.push({ role: "user", content: results });
  }

  return finish(reply, x, "claude");
}

// ── rule-based fallback ──────────────────────────────────────────────────────
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function score(title: string, query: string): number {
  const t = norm(title);
  const q = norm(query);
  if (!q) return 0;
  if (t === q) return 100;
  if (t.includes(q)) return 80;
  if (q.includes(t) && t.length > 2) return 70;
  const qw = q.split(" ").filter((w) => w.length > 1);
  const tw = new Set(t.split(" "));
  const hit = qw.filter((w) => tw.has(w) || [...tw].some((x) => x.startsWith(w) || w.startsWith(x) && x.length > 2)).length;
  return qw.length ? (hit / qw.length) * 60 : 0;
}

function bestMatch(store: Store, collections: string[], query: string): RecordItem | null {
  let best: RecordItem | null = null;
  let bestScore = 0;
  for (const col of collections)
    for (const r of store.list(col)) {
      const s = score(r.title, query) - (r.done ? 30 : 0);
      if (s > bestScore) {
        best = r;
        bestScore = s;
      }
    }
  return bestScore >= 40 ? best : null;
}

function runRules(store: Store, raw: string, ctx: Ctx): JarvisResult {
  const text = raw.trim().replace(/[.!]+$/, "");
  const today = store.today();
  const batchId = newBatch();
  const c: Ctx = { ...ctx, batchId };
  const res = (reply: string, changes: JarvisResult["changes"] = []): JarvisResult => ({
    reply,
    changes,
    batch_id: changes.length ? batchId : null,
    engine: "rules",
  });
  let m: RegExpExecArray | null;

  // What's due …
  if ((m = /^(?:what(?:'s| is)|whats|show(?: me)?|list)\s+(?:due|coming up|upcoming)\s*(today|tomorrow|this week|next week|this month)?\??$/i.exec(text))) {
    const span = (m[1] ?? "this week").toLowerCase();
    let from = today;
    let to = addDays(today, 6 - weekday(today));
    if (span === "today") to = today;
    if (span === "tomorrow") from = to = addDays(today, 1);
    if (span === "next week") {
      from = addDays(startOfWeek(today), 7);
      to = addDays(from, 6);
    }
    if (span === "this month") to = addDays(today, 30);
    const overdue = dueBetween(store.all(), "0000-01-01", addDays(today, -1));
    const items = dueBetween(store.all(), from, to);
    if (!items.length && !overdue.length) return res(`Nothing due ${span}.`);
    const fmt = (r: RecordItem) =>
      `${r.title}${r.amount ? ` ${money(r.amount)}` : r.min_payment ? ` ${money(r.min_payment)}` : ""} (${friendlyDate(r.due_date, today)})`;
    return res(
      [overdue.length ? `Overdue: ${overdue.map(fmt).join("; ")}` : "", items.length ? `Due ${span}: ${items.map(fmt).join("; ")}` : ""]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (/^(brief|summary|morning brief|status|what'?s (up|today))\??$/i.test(text)) return res(buildSummary(store.all(), today).brief || "All clear.");

  // paid X [$amount]
  if ((m = /^(?:i\s+)?paid\s+(?:the\s+)?(.+?)(?:\s+\$?(\d[\d,]*(?:\.\d{1,2})?))?$/i.exec(text))) {
    const r = bestMatch(store, ["bills", "debts"], m[1]);
    if (!r) return res(`Couldn't find a bill or debt matching "${m[1]}".`);
    const done = store.complete(r.collection, r.id, { amount: m[2] ? m[2].replace(/,/g, "") : undefined }, c);
    return res(`Marked ${done.title} paid${done.due_date ? ` · next due ${friendlyDate(done.due_date, today)}` : ""}.`, [
      { action: "complete", collection: r.collection, id: r.id, title: r.title },
    ]);
  }

  // weighed 182 / weight 182.4 [bf 18]
  if ((m = /^(?:weighed|weight|weigh[- ]?in)\s*(?:is|at|:)?\s*(\d{2,3}(?:\.\d)?)(?:\s*(?:lbs?|pounds))?(?:.*?(\d{1,2}(?:\.\d)?)\s*%)?$/i.exec(text))) {
    const r = store.create("weigh_ins", { due_date: today, weight: Number(m[1]), body_fat: m[2] ? Number(m[2]) : null }, c);
    return res(`Logged ${m[1]} lb${m[2] ? ` at ${m[2]}% body fat` : ""}.`, [{ action: "create", collection: "weigh_ins", id: r.id, title: r.title }]);
  }

  // mileage 45200 [for car]
  if ((m = /^(?:mileage|odometer|miles)\s*(?:is|at|:)?\s*(\d[\d,]*)(?:\s+(?:on|for)\s+(?:the\s+)?(.+))?$/i.exec(text))) {
    const vehicles = store.list("vehicles");
    const v = m[2] ? bestMatch(store, ["vehicles"], m[2]) : vehicles[0];
    if (!v) return res("Add a vehicle first.");
    const r = store.update("vehicles", v.id, { mileage: Number(m[1].replace(/,/g, "")) }, c);
    return res(`${r.title} mileage set to ${Number(r.mileage).toLocaleString()}.`, [{ action: "update", collection: "vehicles", id: r.id, title: r.title }]);
  }

  // swing shift Friday / day shift 12/20 / off tomorrow
  if ((m = /^(?:(?:i(?:'m| am)\s+)?(?:working|work)\s+)?(?:an?\s+)?(day|swing|night|off)(?:\s+shift)?\s+(?:on\s+)?(.+)$/i.exec(text))) {
    const date = parseLooseDate(m[2], today);
    if (date) {
      const type = m[1].toLowerCase();
      const existing = store.list("shifts").find((s) => s.due_date === date);
      const title = type === "off" ? "Off" : `${type[0].toUpperCase()}${type.slice(1)} shift`;
      const r = existing
        ? store.update("shifts", existing.id, { shift_type: type, title }, c)
        : store.create("shifts", { due_date: date, shift_type: type, title }, c);
      return res(`${title} set for ${friendlyDate(date, today)}.`, [{ action: existing ? "update" : "create", collection: "shifts", id: r.id, title: r.title }]);
    }
  }

  // cleaned / did / finished X
  if ((m = /^(?:i\s+)?(?:cleaned|did|done|finished|completed|complete|washed|vacuumed|mopped|took out|changed|replaced|check(?:ed)? off)\s+(?:the\s+)?(.+)$/i.exec(text))) {
    const verb = norm(text.split(" ")[0]);
    const query = ["cleaned", "washed", "vacuumed", "mopped"].includes(verb) ? `${verb === "cleaned" ? "" : verb} ${m[1]}` : m[1];
    const r =
      bestMatch(store, ["chores", "checklist", "tasks", "priorities", "maintenance", "decisions", "events"], query) ??
      bestMatch(store, ["chores", "checklist", "tasks", "priorities", "maintenance"], m[1]);
    if (!r) return res(`Couldn't find anything matching "${m[1]}".`);
    const done = store.complete(r.collection, r.id, {}, c);
    const next = COLLECTION_MAP[r.collection].recurring && done.due_date ? ` · next ${friendlyDate(done.due_date, today)}` : "";
    return res(`Checked off ${done.title}${next}.`, [{ action: "complete", collection: r.collection, id: r.id, title: r.title }]);
  }

  // add X [on] <date>
  if ((m = /^(?:add|remind me (?:to|about)|schedule|new)\s+(.+)$/i.exec(text))) {
    let body = m[1];
    let due: string | null = null;
    const words = body.split(" ");
    for (let n = Math.min(4, words.length - 1); n >= 1; n--) {
      const tail = words.slice(-n).join(" ");
      const d = parseLooseDate(tail, today);
      if (d) {
        due = d;
        body = words.slice(0, -n).join(" ").replace(/\s+(on|by|for|due)$/i, "");
        break;
      }
    }
    const lower = body.toLowerCase();
    let collection = "tasks";
    if (/\b(oil|tire|tyre|brake|battery|wiper|filter|rotation|inspection|registration|smog)\b/.test(lower) && store.list("vehicles").length) collection = "maintenance";
    else if (/\b(appointment|appt|dentist|doctor|meeting|party|birthday|dinner|flight|interview)\b/.test(lower) || (due && /\b(oil change)\b/.test(lower)))
      collection = "events";
    else if (/\b(bill|payment)\b/.test(lower)) collection = "bills";
    const fields: Record<string, unknown> = { title: body.replace(/^(a|an|the)\s+/i, "").replace(/^./, (s) => s.toUpperCase()), due_date: due };
    if (collection === "maintenance") fields.vehicle_id = store.list("vehicles")[0].id;
    if (collection === "events") fields.kind = /appointment|appt|dentist|doctor/.test(lower) ? "appointment" : "reminder";
    const r = store.create(collection, fields, c);
    return res(`Added ${COLLECTION_MAP[collection].singular} "${r.title}"${due ? ` for ${friendlyDate(due, today)}` : ""}.`, [
      { action: "create", collection, id: r.id, title: r.title },
    ]);
  }

  return res(
    config.xaiKey || config.anthropicKey
      ? "I didn't catch that."
      : `Try "paid Xfinity", "cleaned bathroom", "add oil change Feb 1", "weighed 182" or "what's due this week". Add an LLM key for free-form commands.`,
  );
}

export async function runJarvis(store: Store, text: string, ctx: Ctx): Promise<JarvisResult> {
  const input = String(text ?? "").trim().slice(0, 1000);
  if (!input) throw new HttpError(400, "Say something");
  const engine = config.xaiKey ? runGrok : config.anthropicKey ? runClaude : null;
  if (!engine) return runRules(store, input, ctx);
  try {
    return await engine(store, input, ctx);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error("[jarvis] AI failed, using rules:", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
    const r = runRules(store, input, ctx);
    return { ...r, reply: r.changes.length ? r.reply : `${r.reply} (AI unavailable right now)` };
  }
}

export const _test = { runRules, score };
