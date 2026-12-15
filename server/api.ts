// REST API. Every route works with either the browser session or the bearer token.

import express, { type NextFunction, type Response } from "express";
import type { AuthedRequest } from "./auth.ts";
import { HttpError, type Ctx, type Store } from "./store.ts";
import { COLLECTIONS, MODULES } from "../shared/schema.ts";
import { buildSummary } from "../shared/logic.ts";
import { isISODate } from "../shared/dates.ts";
import { config } from "./config.ts";
import { runJarvis } from "./jarvis.ts";

type Handler = (req: AuthedRequest, res: Response) => unknown;
const wrap = (fn: Handler) => async (req: AuthedRequest, res: Response, next: NextFunction) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    next(e);
  }
};

const ctxOf = (req: AuthedRequest, fallback = "web"): Ctx => {
  if (req.auth?.kind === "token") return { source: "api", actor: req.auth.actor };
  return { source: String(req.headers["x-source"] ?? fallback).slice(0, 20) === "jarvis" ? "jarvis" : fallback, actor: "owner" };
};

export function createApi(store: Store) {
  const r = express.Router();

  r.get("/schema", wrap(() => ({ modules: MODULES, collections: COLLECTIONS })));

  r.get(
    "/state",
    wrap(() => ({ today: store.today(), timezone: config.timezone, records: store.all(), updated: store.lastUpdated() })),
  );

  r.get(
    "/summary",
    wrap((req) => {
      const date = isISODate(req.query.date) ? req.query.date : store.today();
      const s = buildSummary(store.all(), date);
      if (req.query.format === "text") return void req.res!.type("text/plain").send(s.brief);
      return s;
    }),
  );

  r.get(
    "/export",
    wrap((req, res) => {
      const data = store.exportAll(req.query.activity === "1" || req.query.activity === "true");
      if (req.query.download !== "0") res.setHeader("Content-Disposition", `attachment; filename="command-center-${store.today()}.json"`);
      return data;
    }),
  );

  r.post(
    "/import",
    wrap((req) => {
      const mode = req.query.mode === "replace" || req.body?.mode === "replace" ? "replace" : "merge";
      return store.importAll(req.body, { ...ctxOf(req), source: req.auth?.kind === "token" ? "api" : "import" }, mode);
    }),
  );

  r.get(
    "/activity",
    wrap((req) =>
      store.activity({
        limit: Number(req.query.limit) || 100,
        collection: req.query.collection ? String(req.query.collection) : undefined,
        recordId: req.query.record_id ? String(req.query.record_id) : undefined,
        before: Number(req.query.before) || undefined,
      }),
    ),
  );
  r.post("/activity/:id/undo", wrap((req) => store.undoActivity(Number(req.params.id), ctxOf(req))));
  r.post("/undo/:batch", wrap((req) => store.undoBatch(String(req.params.batch), ctxOf(req))));

  r.post(
    "/jarvis",
    wrap((req) => runJarvis(store, String(req.body?.text ?? ""), req.auth?.kind === "token" ? ctxOf(req) : { source: "jarvis", actor: "owner" })),
  );

  // ── per-collection CRUD ────────────────────────────────────────────────────
  r.get(
    "/:collection",
    wrap((req) =>
      store.list(String(req.params.collection), {
        includeDone: req.query.include_done === "0" || req.query.include_done === "false" ? false : undefined,
        q: req.query.q ? String(req.query.q) : undefined,
        dueBefore: isISODate(req.query.due_before) ? req.query.due_before : undefined,
        limit: Number(req.query.limit) || undefined,
      }),
    ),
  );
  r.post(
    "/:collection",
    wrap((req, res) => {
      const col = String(req.params.collection);
      if (Array.isArray(req.body)) {
        res.status(201);
        return req.body.map((item) => store.create(col, item ?? {}, ctxOf(req)));
      }
      res.status(201);
      return store.create(col, req.body ?? {}, ctxOf(req));
    }),
  );
  r.get(
    "/:collection/:id",
    wrap((req) => {
      const rec = store.get(String(req.params.collection), String(req.params.id));
      return { ...rec, history: store.activity({ recordId: rec.id, limit: 50 }).map(({ before: _b, after: _a, ...h }) => h) };
    }),
  );
  r.patch("/:collection/:id", wrap((req) => store.update(String(req.params.collection), String(req.params.id), req.body ?? {}, ctxOf(req))));
  r.put("/:collection/:id", wrap((req) => store.update(String(req.params.collection), String(req.params.id), req.body ?? {}, ctxOf(req))));
  r.delete("/:collection/:id", wrap((req) => store.remove(String(req.params.collection), String(req.params.id), ctxOf(req))));
  r.post("/:collection/:id/complete", wrap((req) => store.complete(String(req.params.collection), String(req.params.id), req.body ?? {}, ctxOf(req))));
  r.post("/:collection/:id/uncomplete", wrap((req) => store.uncomplete(String(req.params.collection), String(req.params.id), ctxOf(req))));

  r.use((err: unknown, _req: AuthedRequest, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err instanceof SyntaxError) return res.status(400).json({ error: "Invalid JSON" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  });

  return r;
}
