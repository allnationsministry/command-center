import express from "express";
import cookieParser from "cookie-parser";
import fs from "node:fs";
import path from "node:path";
import { checkConfig, config } from "./config.ts";
import { openDb } from "./db.ts";
import { Store } from "./store.ts";
import { createAuth } from "./auth.ts";
import { createApi } from "./api.ts";

const db = openDb();
const store = new Store(db);
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)");
  if (config.production) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
  }
  if (req.path.startsWith("/api") || req.path.startsWith("/auth")) res.setHeader("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());

// Browser-originated writes must come from our own origin (CSRF defence on top of SameSite cookies).
app.use((req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method) || req.headers.authorization) return next();
  const origin = req.headers.origin;
  if (origin && origin !== config.appUrl && !(origin.startsWith("http://localhost") && !config.production))
    return res.status(403).json({ error: "Bad origin" });
  next();
});

app.get("/healthz", (_req, res) => res.json({ ok: true }));
app.get("/robots.txt", (_req, res) => res.type("text/plain").send("User-agent: *\nDisallow: /\n"));

const auth = createAuth(db);
app.use("/auth", auth.router);
app.use("/api", auth.requireAuth, createApi(store));

const dist = path.resolve("dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: "1h", setHeaders: (res, file) => {
    if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    if (file.endsWith("sw.js")) res.setHeader("Cache-Control", "no-cache");
  } }));
  app.get(/^\/(?!api|auth).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.listen(config.port, () => {
  console.log(`Command Center API on :${config.port} (tz ${config.timezone})`);
  for (const w of checkConfig()) console.warn("  ⚠", w);
});
