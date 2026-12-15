// Single-user auth: email magic link (bootstrap + fallback) and passkeys (WebAuthn).
// Browser sessions use an httpOnly cookie; outside tools use the API bearer token.

import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { DB } from "./db.ts";
import { apiTokenEnabled, config } from "./config.ts";
import { b64urlToBytes, bytesToB64url, randomId, safeEqual, sha256 } from "./crypto.ts";

const COOKIE = "cc_session";
const token = () => randomId(32);

export interface AuthInfo {
  kind: "session" | "token";
  actor: string;
}
export type AppEnv = { Variables: { auth: AuthInfo } };
type C = Context<AppEnv>;

export const clientIp = (c: Context) => c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0].trim() ?? "local";

// ── tiny in-memory rate limiter (lives as long as the Durable Object stays warm) ──
const hits = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const t = Date.now();
  const list = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
  list.push(t);
  hits.set(key, list);
  return list.length <= max;
}

const body = async (c: C): Promise<Record<string, any>> => {
  try {
    return (await c.req.json()) ?? {};
  } catch {
    return {};
  }
};

export function createAuth(db: DB) {
  const app = new Hono<AppEnv>();

  // Short-lived WebAuthn challenges, stored in the database so they survive a restart.
  db.exec("CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, challenge TEXT NOT NULL, expires INTEGER NOT NULL)");
  const putChallenge = (c: C, challenge: string) => {
    const id = token();
    db.prepare("DELETE FROM challenges WHERE expires < ?").run(Date.now());
    db.prepare("INSERT INTO challenges (id, challenge, expires) VALUES (?, ?, ?)").run(id, challenge, Date.now() + 5 * 60_000);
    setCookie(c, "cc_chal", id, { httpOnly: true, sameSite: "Strict", secure: config.production, maxAge: 300, path: "/auth" });
  };
  const takeChallenge = (c: C): string | null => {
    const id = getCookie(c, "cc_chal");
    if (!id) return null;
    const row = db.prepare("SELECT challenge, expires FROM challenges WHERE id = ?").get(id) as { challenge: string; expires: number } | undefined;
    db.prepare("DELETE FROM challenges WHERE id = ?").run(id);
    return row && row.expires > Date.now() ? row.challenge : null;
  };

  async function startSession(c: C) {
    const t = token();
    const expires = new Date(Date.now() + config.sessionDays * 86400_000);
    db.prepare("INSERT INTO sessions (token_hash, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?)").run(
      await sha256(t),
      new Date().toISOString(),
      expires.toISOString(),
      (c.req.header("user-agent") ?? "").slice(0, 200),
    );
    setCookie(c, COOKIE, t, { httpOnly: true, sameSite: "Lax", secure: config.production, expires, path: "/" });
  }

  async function sessionValid(c: Context): Promise<boolean> {
    const t = getCookie(c, COOKIE);
    if (!t) return false;
    const row = db.prepare("SELECT expires_at FROM sessions WHERE token_hash = ?").get(await sha256(t)) as { expires_at: string } | undefined;
    return !!row && row.expires_at > new Date().toISOString();
  }

  const passkeyCount = () => (db.prepare("SELECT COUNT(*) AS n FROM passkeys").get() as { n: number }).n;

  /** Middleware: accept a valid session cookie OR the API bearer token. */
  const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
    const header = c.req.header("authorization") ?? "";
    if (header.startsWith("Bearer ")) {
      if (apiTokenEnabled() && (await safeEqual(header.slice(7).trim(), config.apiToken))) {
        c.set("auth", { kind: "token", actor: (c.req.header("x-actor") ?? "api-client").slice(0, 60) });
        return next();
      }
      if (!rateLimit(`badtoken:${clientIp(c)}`, 20, 60_000)) return c.json({ error: "Too many attempts" }, 429);
      return c.json({ error: "Invalid token" }, 401);
    }
    if (await sessionValid(c)) {
      c.set("auth", { kind: "session", actor: "owner" });
      return next();
    }
    return c.json({ error: "Not signed in" }, 401);
  };
  const sessionOnly = (c: C) => (c.get("auth")?.kind === "session" ? null : c.json({ error: "Only allowed from a signed-in browser" }, 403));

  app.get("/status", async (c) =>
    c.json({
      authenticated: await sessionValid(c),
      passkeys: passkeyCount(),
      ownerConfigured: !!config.ownerEmail,
      emailDelivery: config.resendKey ? "email" : "server-log",
    }),
  );

  // ── magic link ────────────────────────────────────────────────────────────
  app.post("/magic/request", async (c) => {
    const email = String((await body(c)).email ?? "").trim().toLowerCase();
    if (!rateLimit(`magic:${clientIp(c)}`, 5, 15 * 60_000)) return c.json({ error: "Too many requests, try later" }, 429);
    // Always answer the same way so the owner's address can't be probed.
    const reply = c.json({ ok: true, message: "If that address is the owner's, a sign-in link is on its way." });
    if (!config.ownerEmail || email !== config.ownerEmail) return reply;
    const t = token();
    db.prepare("INSERT INTO magic_links (token_hash, expires_at) VALUES (?, ?)").run(await sha256(t), new Date(Date.now() + 15 * 60_000).toISOString());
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
      console.log(`[auth] Magic sign-in link (valid 15 min): ${link}`);
    }
    return reply;
  });

  app.get("/magic/verify", async (c) => {
    const t = c.req.query("token") ?? "";
    if (!rateLimit(`verify:${clientIp(c)}`, 10, 15 * 60_000)) return c.text("Too many attempts", 429);
    const h = await sha256(t);
    const row = db.prepare("SELECT expires_at, used_at FROM magic_links WHERE token_hash = ?").get(h) as
      | { expires_at: string; used_at: string | null }
      | undefined;
    if (!row || row.used_at || row.expires_at < new Date().toISOString()) return c.redirect("/?login=expired");
    db.prepare("UPDATE magic_links SET used_at = ? WHERE token_hash = ?").run(new Date().toISOString(), h);
    db.prepare("DELETE FROM magic_links WHERE expires_at < ?").run(new Date().toISOString());
    await startSession(c);
    return c.redirect("/?welcome=1");
  });

  // ── passkeys ──────────────────────────────────────────────────────────────
  app.post("/passkey/register/options", requireAuth, async (c) => {
    const denied = sessionOnly(c);
    if (denied) return denied;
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
    putChallenge(c, options.challenge);
    return c.json(options);
  });

  app.post("/passkey/register/verify", requireAuth, async (c) => {
    const denied = sessionOnly(c);
    if (denied) return denied;
    const expectedChallenge = takeChallenge(c);
    if (!expectedChallenge) return c.json({ error: "Challenge expired, try again" }, 400);
    const b = await body(c);
    try {
      const v = await verifyRegistrationResponse({ response: b.response, expectedChallenge, expectedOrigin: config.appUrl, expectedRPID: config.rpId });
      if (!v.verified || !v.registrationInfo) return c.json({ error: "Verification failed" }, 400);
      const { credential } = v.registrationInfo;
      db.prepare("INSERT INTO passkeys (id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
        credential.id,
        bytesToB64url(credential.publicKey),
        credential.counter,
        JSON.stringify(credential.transports ?? []),
        String(b.name ?? "Passkey").slice(0, 60),
        new Date().toISOString(),
      );
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });

  app.post("/passkey/login/options", async (c) => {
    if (!rateLimit(`pk:${clientIp(c)}`, 20, 15 * 60_000)) return c.json({ error: "Too many attempts" }, 429);
    const options = await generateAuthenticationOptions({ rpID: config.rpId, userVerification: "preferred" });
    putChallenge(c, options.challenge);
    return c.json(options);
  });

  app.post("/passkey/login/verify", async (c) => {
    const expectedChallenge = takeChallenge(c);
    if (!expectedChallenge) return c.json({ error: "Challenge expired, try again" }, 400);
    const response = (await body(c)).response;
    const row = db.prepare("SELECT * FROM passkeys WHERE id = ?").get(String(response?.id ?? "")) as
      | { id: string; public_key: string; counter: number; transports: string | null }
      | undefined;
    if (!row) return c.json({ error: "Unknown passkey" }, 400);
    try {
      const v = await verifyAuthenticationResponse({
        response,
        expectedChallenge,
        expectedOrigin: config.appUrl,
        expectedRPID: config.rpId,
        credential: {
          id: row.id,
          publicKey: b64urlToBytes(row.public_key) as Uint8Array<ArrayBuffer>,
          counter: row.counter,
          transports: row.transports ? JSON.parse(row.transports) : undefined,
        },
      });
      if (!v.verified) return c.json({ error: "Verification failed" }, 400);
      db.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?").run(v.authenticationInfo.newCounter, new Date().toISOString(), row.id);
      await startSession(c);
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });

  app.get("/passkeys", requireAuth, (c) => c.json(db.prepare("SELECT id, name, created_at, last_used_at FROM passkeys ORDER BY created_at").all()));

  app.delete("/passkeys/:id", requireAuth, (c) => {
    const denied = sessionOnly(c);
    if (denied) return denied;
    db.prepare("DELETE FROM passkeys WHERE id = ?").run(c.req.param("id"));
    return c.json({ ok: true });
  });

  app.post("/logout", async (c) => {
    const t = getCookie(c, COOKIE);
    if (t) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(await sha256(t));
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  app.post("/logout-everywhere", requireAuth, (c) => {
    const denied = sessionOnly(c);
    if (denied) return denied;
    db.prepare("DELETE FROM sessions").run();
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  return { app, requireAuth };
}
