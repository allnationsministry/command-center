// Single-user auth: email magic link (bootstrap + fallback) and passkeys (WebAuthn).
// Browser sessions use an httpOnly cookie; outside tools use the API bearer token.

import crypto from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { DB } from "./db.ts";
import { apiTokenEnabled, config } from "./config.ts";

const COOKIE = "cc_session";
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const token = () => crypto.randomBytes(32).toString("base64url");

export interface AuthedRequest extends Request {
  auth?: { kind: "session" | "token"; actor: string };
}

// ── tiny in-memory rate limiter ───────────────────────────────────────────
const hits = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const t = Date.now();
  const list = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
  list.push(t);
  hits.set(key, list);
  return list.length <= max;
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(sha(a));
  const bb = Buffer.from(sha(b));
  return crypto.timingSafeEqual(ab, bb);
}

export function createAuth(db: DB) {
  const router = express.Router();

  // Short-lived WebAuthn challenges, keyed by a random cookie value.
  const challenges = new Map<string, { challenge: string; expires: number }>();
  const putChallenge = (res: Response, challenge: string) => {
    const id = token();
    challenges.set(id, { challenge, expires: Date.now() + 5 * 60_000 });
    res.cookie("cc_chal", id, { httpOnly: true, sameSite: "strict", secure: config.production, maxAge: 5 * 60_000, path: "/auth" });
  };
  const takeChallenge = (req: Request): string | null => {
    const id = req.cookies?.cc_chal;
    const c = id ? challenges.get(id) : undefined;
    if (id) challenges.delete(id);
    return c && c.expires > Date.now() ? c.challenge : null;
  };

  function startSession(req: Request, res: Response) {
    const t = token();
    const expires = new Date(Date.now() + config.sessionDays * 86400_000);
    db.prepare("INSERT INTO sessions (token_hash, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?)").run(
      sha(t),
      new Date().toISOString(),
      expires.toISOString(),
      String(req.headers["user-agent"] ?? "").slice(0, 200),
    );
    res.cookie(COOKIE, t, { httpOnly: true, sameSite: "lax", secure: config.production, expires, path: "/" });
  }

  function sessionValid(req: Request): boolean {
    const t = req.cookies?.[COOKIE];
    if (!t) return false;
    const row = db.prepare("SELECT expires_at FROM sessions WHERE token_hash = ?").get(sha(t)) as { expires_at: string } | undefined;
    return !!row && row.expires_at > new Date().toISOString();
  }

  const passkeyCount = () => (db.prepare("SELECT COUNT(*) AS n FROM passkeys").get() as { n: number }).n;

  /** Middleware: accept a valid session cookie OR the API bearer token. */
  function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    const header = req.headers.authorization ?? "";
    if (header.startsWith("Bearer ")) {
      if (apiTokenEnabled() && safeEqual(header.slice(7).trim(), config.apiToken)) {
        req.auth = { kind: "token", actor: String(req.headers["x-actor"] ?? "api-client").slice(0, 60) };
        return next();
      }
      if (!rateLimit(`badtoken:${req.ip}`, 20, 60_000)) return res.status(429).json({ error: "Too many attempts" });
      return res.status(401).json({ error: "Invalid token" });
    }
    if (sessionValid(req)) {
      req.auth = { kind: "session", actor: "owner" };
      return next();
    }
    return res.status(401).json({ error: "Not signed in" });
  }

  router.get("/status", (req, res) => {
    res.json({
      authenticated: sessionValid(req),
      passkeys: passkeyCount(),
      ownerConfigured: !!config.ownerEmail,
      emailDelivery: config.resendKey ? "email" : "server-log",
    });
  });

  // ── magic link ────────────────────────────────────────────────────────────
  router.post("/magic/request", async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (!rateLimit(`magic:${req.ip}`, 5, 15 * 60_000)) return res.status(429).json({ error: "Too many requests, try later" });
    // Always answer the same way so the owner's address can't be probed.
    res.json({ ok: true, message: "If that address is the owner's, a sign-in link is on its way." });
    if (!config.ownerEmail || email !== config.ownerEmail) return;
    const t = token();
    db.prepare("INSERT INTO magic_links (token_hash, expires_at) VALUES (?, ?)").run(sha(t), new Date(Date.now() + 15 * 60_000).toISOString());
    const link = `${config.appUrl}/auth/magic/verify?token=${t}`;
    if (config.resendKey) {
      try {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${config.resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: config.mailFrom,
            to: [config.ownerEmail],
            subject: "Your Command Center sign-in link",
            text: `Sign in (valid 15 minutes, one use):\n\n${link}\n\nIf you didn't request this, ignore it.`,
          }),
        });
        if (!r.ok) console.error("[auth] magic link email failed:", r.status, await r.text());
      } catch (e) {
        console.error("[auth] magic link email failed:", e);
      }
    } else {
      console.log(`\n[auth] Magic sign-in link (valid 15 min):\n${link}\n`);
    }
  });

  router.get("/magic/verify", (req, res) => {
    const t = String(req.query.token ?? "");
    if (!rateLimit(`verify:${req.ip}`, 10, 15 * 60_000)) return res.status(429).send("Too many attempts");
    const row = db.prepare("SELECT expires_at, used_at FROM magic_links WHERE token_hash = ?").get(sha(t)) as
      | { expires_at: string; used_at: string | null }
      | undefined;
    if (!row || row.used_at || row.expires_at < new Date().toISOString()) return res.redirect("/?login=expired");
    db.prepare("UPDATE magic_links SET used_at = ? WHERE token_hash = ?").run(new Date().toISOString(), sha(t));
    db.prepare("DELETE FROM magic_links WHERE expires_at < ?").run(new Date().toISOString());
    startSession(req, res);
    res.redirect("/?welcome=1");
  });

  // ── passkeys ──────────────────────────────────────────────────────────────
  router.post("/passkey/register/options", requireAuth, async (req: AuthedRequest, res) => {
    if (req.auth?.kind !== "session") return res.status(403).json({ error: "Passkeys can only be added from a signed-in browser" });
    const existing = db.prepare("SELECT id, transports FROM passkeys").all() as { id: string; transports: string | null }[];
    const options = await generateRegistrationOptions({
      rpName: "Command Center",
      rpID: config.rpId,
      userName: config.ownerEmail || "owner",
      userDisplayName: "Owner",
      attestationType: "none",
      excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports ? JSON.parse(p.transports) : undefined })),
      authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
    });
    putChallenge(res, options.challenge);
    res.json(options);
  });

  router.post("/passkey/register/verify", requireAuth, async (req: AuthedRequest, res) => {
    if (req.auth?.kind !== "session") return res.status(403).json({ error: "Forbidden" });
    const expectedChallenge = takeChallenge(req);
    if (!expectedChallenge) return res.status(400).json({ error: "Challenge expired, try again" });
    try {
      const v = await verifyRegistrationResponse({
        response: req.body.response,
        expectedChallenge,
        expectedOrigin: config.appUrl,
        expectedRPID: config.rpId,
      });
      if (!v.verified || !v.registrationInfo) return res.status(400).json({ error: "Verification failed" });
      const { credential } = v.registrationInfo;
      db.prepare("INSERT INTO passkeys (id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
        credential.id,
        Buffer.from(credential.publicKey),
        credential.counter,
        JSON.stringify(credential.transports ?? []),
        String(req.body.name ?? "Passkey").slice(0, 60),
        new Date().toISOString(),
      );
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.post("/passkey/login/options", async (req, res) => {
    if (!rateLimit(`pk:${req.ip}`, 20, 15 * 60_000)) return res.status(429).json({ error: "Too many attempts" });
    const options = await generateAuthenticationOptions({ rpID: config.rpId, userVerification: "preferred" });
    putChallenge(res, options.challenge);
    res.json(options);
  });

  router.post("/passkey/login/verify", async (req, res) => {
    const expectedChallenge = takeChallenge(req);
    if (!expectedChallenge) return res.status(400).json({ error: "Challenge expired, try again" });
    const response = req.body?.response;
    const row = db.prepare("SELECT * FROM passkeys WHERE id = ?").get(String(response?.id ?? "")) as
      | { id: string; public_key: Buffer; counter: number; transports: string | null }
      | undefined;
    if (!row) return res.status(400).json({ error: "Unknown passkey" });
    try {
      const v = await verifyAuthenticationResponse({
        response,
        expectedChallenge,
        expectedOrigin: config.appUrl,
        expectedRPID: config.rpId,
        credential: {
          id: row.id,
          publicKey: new Uint8Array(row.public_key),
          counter: row.counter,
          transports: row.transports ? JSON.parse(row.transports) : undefined,
        },
      });
      if (!v.verified) return res.status(400).json({ error: "Verification failed" });
      db.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?").run(
        v.authenticationInfo.newCounter,
        new Date().toISOString(),
        row.id,
      );
      startSession(req, res);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.get("/passkeys", requireAuth, (_req, res) => {
    res.json(db.prepare("SELECT id, name, created_at, last_used_at FROM passkeys ORDER BY created_at").all());
  });

  router.delete("/passkeys/:id", requireAuth, (req: AuthedRequest, res) => {
    if (req.auth?.kind !== "session") return res.status(403).json({ error: "Forbidden" });
    db.prepare("DELETE FROM passkeys WHERE id = ?").run(req.params.id);
    res.json({ ok: true });
  });

  router.post("/logout", (req, res) => {
    const t = req.cookies?.[COOKIE];
    if (t) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha(t));
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  router.post("/logout-everywhere", requireAuth, (req: AuthedRequest, res) => {
    if (req.auth?.kind !== "session") return res.status(403).json({ error: "Forbidden" });
    db.prepare("DELETE FROM sessions").run();
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  return { router, requireAuth };
}
