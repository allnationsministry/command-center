// The HTTP app for /api and /auth, independent of where it runs.
// In production it runs inside the Durable Object (see worker/index.ts); tests call it directly.

import { Hono } from "hono";
import { config } from "./config.ts";
import { migrate, type DB } from "./db.ts";
import { HttpError, Store } from "./store.ts";
import { createAuth, type AppEnv } from "./auth.ts";
import { createApi } from "./api.ts";

export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "no-store",
};

export function createApp(db: DB) {
  migrate(db);
  const store = new Store(db);
  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    // Browser-originated writes must come from our own origin (CSRF defence on top of SameSite cookies).
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method) && !c.req.header("authorization")) {
      const origin = c.req.header("origin");
      if (origin && origin !== config.appUrl && !(!config.production && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)))
        return c.json({ error: "Bad origin" }, 403);
    }
    await next();
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(k, v);
  });

  const auth = createAuth(db);
  app.route("/auth", auth.app);
  app.use("/api/*", auth.requireAuth);
  app.route("/api", createApi(store));

  app.notFound((c) => c.json({ error: "Not found" }, 404));
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof SyntaxError) return c.json({ error: "Invalid JSON" }, 400);
    console.error(err);
    return c.json({ error: "Server error" }, 500);
  });

  return { app, store };
}
