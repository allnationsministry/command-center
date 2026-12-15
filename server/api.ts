// REST API. Every route works with either the browser session or the bearer token.

import { Hono, type Context } from "hono";
import type { AppEnv } from "./auth.ts";
import { type Ctx, type Store } from "./store.ts";
import { COLLECTIONS, MODULES } from "../shared/schema.ts";
import { buildSummary } from "../shared/logic.ts";
import { isISODate } from "../shared/dates.ts";
import { config } from "./config.ts";
import { runJarvis } from "./jarvis.ts";

type C = Context<AppEnv>;

const ctxOf = (c: C, fallback = "web"): Ctx => {
  const auth = c.get("auth");
  if (auth?.kind === "token") return { source: "api", actor: auth.actor };
  return { source: fallback, actor: "owner" };
};

/** Parses the JSON body; an empty body becomes {}. Invalid JSON is a 400 (SyntaxError, handled in app.ts). */
const json = async (c: C): Promise<any> => {
  const text = await c.req.text();
  return text.trim() ? JSON.parse(text) : {};
};

export function createApi(store: Store) {
  const r = new Hono<AppEnv>();

  r.get("/schema", (c) => c.json({ modules: MODULES, collections: COLLECTIONS }));

  r.get("/state", (c) => c.json({ today: store.today(), timezone: config.timezone, records: store.all(), updated: store.lastUpdated() }));

  r.get("/summary", (c) => {
    const q = c.req.query("date");
    const s = buildSummary(store.all(), isISODate(q) ? q : store.today());
    return c.req.query("format") === "text" ? c.text(s.brief) : c.json(s);
  });

  r.get("/export", (c) => {
    const a = c.req.query("activity");
    const data = store.exportAll(a === "1" || a === "true");
    if (c.req.query("download") !== "0") c.header("Content-Disposition", `attachment; filename="command-center-${store.today()}.json"`);
    return c.json(data);
  });

  r.post("/import", async (c) => {
    const b = await json(c);
    const mode = c.req.query("mode") === "replace" || b?.mode === "replace" ? "replace" : "merge";
    return c.json(store.importAll(b, { ...ctxOf(c), source: c.get("auth")?.kind === "token" ? "api" : "import" }, mode));
  });

  r.get("/activity", (c) =>
    c.json(
      store.activity({
        limit: Number(c.req.query("limit")) || 100,
        collection: c.req.query("collection") || undefined,
        recordId: c.req.query("record_id") || undefined,
        before: Number(c.req.query("before")) || undefined,
      }),
    ),
  );
  r.post("/activity/:id/undo", (c) => c.json(store.undoActivity(Number(c.req.param("id")), ctxOf(c))));
  r.post("/undo/:batch", (c) => c.json(store.undoBatch(c.req.param("batch"), ctxOf(c))));

  r.post("/jarvis", async (c) => {
    const b = await json(c);
    const ctx = c.get("auth")?.kind === "token" ? ctxOf(c) : { source: "jarvis", actor: "owner" };
    return c.json(await runJarvis(store, String(b?.text ?? ""), ctx));
  });

  // ── per-collection CRUD ────────────────────────────────────────────────────
  r.get("/:collection", (c) => {
    const inc = c.req.query("include_done");
    const due = c.req.query("due_before");
    return c.json(
      store.list(c.req.param("collection"), {
        includeDone: inc === "0" || inc === "false" ? false : undefined,
        q: c.req.query("q") || undefined,
        dueBefore: isISODate(due) ? due : undefined,
        limit: Number(c.req.query("limit")) || undefined,
      }),
    );
  });
  r.post("/:collection", async (c) => {
    const col = c.req.param("collection");
    const b = await json(c);
    if (Array.isArray(b)) return c.json(b.map((item) => store.create(col, item ?? {}, ctxOf(c))), 201);
    return c.json(store.create(col, b ?? {}, ctxOf(c)), 201);
  });
  r.get("/:collection/:id", (c) => {
    const rec = store.get(c.req.param("collection"), c.req.param("id"));
    return c.json({ ...rec, history: store.activity({ recordId: rec.id, limit: 50 }).map(({ before: _b, after: _a, ...h }) => h) });
  });
  const update = async (c: C) => c.json(store.update(c.req.param("collection")!, c.req.param("id")!, (await json(c)) ?? {}, ctxOf(c)));
  r.patch("/:collection/:id", update);
  r.put("/:collection/:id", update);
  r.delete("/:collection/:id", (c) => c.json(store.remove(c.req.param("collection"), c.req.param("id"), ctxOf(c))));
  r.post("/:collection/:id/complete", async (c) => c.json(store.complete(c.req.param("collection"), c.req.param("id"), (await json(c)) ?? {}, ctxOf(c))));
  r.post("/:collection/:id/uncomplete", (c) => c.json(store.uncomplete(c.req.param("collection"), c.req.param("id"), ctxOf(c))));

  return r;
}
