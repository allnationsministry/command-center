// Cloudflare Worker entry.
// Static files (the React app) are served by Workers Static Assets; /api and /auth go to a
// single Durable Object whose built-in SQLite database holds all data.

import { DurableObject } from "cloudflare:workers";
import { initConfig, checkConfig } from "../server/config.ts";
import { createApp } from "../server/app.ts";
import type { DB } from "../server/db.ts";

export interface Env {
  ASSETS: Fetcher;
  CC: DurableObjectNamespace<CommandCenter>;
  APP_URL?: string;
  APP_TIMEZONE?: string;
  OWNER_EMAIL?: string;
  API_TOKEN?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  XAI_API_KEY?: string;
  XAI_MODEL?: string;
  JARVIS_INSTRUCTIONS?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
}

/** Adapts Durable Object SQLite storage to the small synchronous DB interface the store uses. */
function durableDb(storage: DurableObjectStorage): DB {
  const sql = storage.sql;
  const norm = (params: unknown[]) =>
    params.map((v) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v)) as SqlStorageValue[];
  let depth = 0;
  return {
    prepare: (q) => ({
      get: (...p) => sql.exec(q, ...norm(p)).toArray()[0],
      all: (...p) => sql.exec(q, ...norm(p)).toArray(),
      run: (...p) => {
        const cur = sql.exec(q, ...norm(p));
        cur.toArray();
        return { changes: cur.rowsWritten };
      },
    }),
    exec: (q) => void sql.exec(q),
    transaction: (fn) => () => {
      if (depth > 0) return fn();
      depth++;
      try {
        return storage.transactionSync(fn);
      } finally {
        depth--;
      }
    },
  };
}

export class CommandCenter extends DurableObject<Env> {
  private app: ReturnType<typeof createApp>["app"];

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    initConfig(env as unknown as Record<string, unknown>);
    for (const w of checkConfig()) console.warn("[config]", w);
    this.app = createApp(durableDb(ctx.storage)).app;
  }

  fetch(request: Request) {
    return this.app.fetch(request);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/healthz") return Response.json({ ok: true });
    if (pathname.startsWith("/api/") || pathname === "/api" || pathname.startsWith("/auth/")) {
      // One user, one database: every request goes to the same Durable Object.
      return env.CC.get(env.CC.idFromName("owner")).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
