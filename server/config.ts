import fs from "node:fs";
import path from "node:path";

// Minimal .env loader (no dependency). Real environment variables win.
const envFile = path.resolve(".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    const val = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
}

const env = process.env;
const appUrl = new URL(env.APP_URL || "http://localhost:5173");

export const config = {
  port: Number(env.PORT || 3001),
  production: env.NODE_ENV === "production",
  dataDir: path.resolve(env.DATA_DIR || "./data"),
  appUrl: appUrl.origin,
  rpId: appUrl.hostname,
  ownerEmail: (env.OWNER_EMAIL || "").trim().toLowerCase(),
  apiToken: env.API_TOKEN || "",
  anthropicKey: env.ANTHROPIC_API_KEY || "",
  anthropicModel: env.ANTHROPIC_MODEL || "claude-opus-5-5",
  timezone: env.APP_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone,
  resendKey: env.RESEND_API_KEY || "",
  mailFrom: env.MAIL_FROM || "Command Center <onboarding@resend.dev>",
  sessionDays: Number(env.SESSION_DAYS || 30),
};

export function checkConfig(): string[] {
  const warn: string[] = [];
  if (!config.ownerEmail) warn.push("OWNER_EMAIL is not set: nobody can sign in.");
  if (!config.apiToken || config.apiToken === "change-me" || config.apiToken.length < 24)
    warn.push("API_TOKEN is missing or weak (use 32+ random chars): bearer-token API access is disabled.");
  if (!config.anthropicKey) warn.push("ANTHROPIC_API_KEY not set: Jarvis uses the simple built-in parser.");
  if (config.production && appUrl.protocol !== "https:") warn.push("APP_URL should be https in production (passkeys require it).");
  return warn;
}

export const apiTokenEnabled = () => config.apiToken.length >= 24 && config.apiToken !== "change-me";
