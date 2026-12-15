// Settings come from Cloudflare vars/secrets (or process.env in tests and scripts).
// initConfig() must run before anything reads `config`.

export type EnvVars = Record<string, unknown>;

export const config = {
  production: false,
  appUrl: "http://localhost:8787",
  rpId: "localhost",
  ownerEmail: "",
  apiToken: "",
  anthropicKey: "",
  anthropicModel: "claude-opus-5-5",
  xaiKey: "",
  xaiModel: "grok-4.7",
  jarvisInstructions: "",
  timezone: "UTC",
  resendKey: "",
  mailFrom: "Command Center <onboarding@resend.dev>",
  sessionDays: 30,
};

export function initConfig(env: EnvVars) {
  const s = (k: string) => (typeof env[k] === "string" ? (env[k] as string) : "");
  const appUrl = new URL(s("APP_URL") || "http://localhost:8787");
  Object.assign(config, {
    production: appUrl.protocol === "https:",
    appUrl: appUrl.origin,
    rpId: appUrl.hostname,
    ownerEmail: s("OWNER_EMAIL").trim().toLowerCase(),
    apiToken: s("API_TOKEN"),
    anthropicKey: s("ANTHROPIC_API_KEY"),
    anthropicModel: s("ANTHROPIC_MODEL") || "claude-opus-5-5",
    xaiKey: s("XAI_API_KEY"),
    xaiModel: s("XAI_MODEL") || "grok-4.7",
    jarvisInstructions: s("JARVIS_INSTRUCTIONS"),
    timezone: s("APP_TIMEZONE") || "UTC",
    resendKey: s("RESEND_API_KEY"),
    mailFrom: s("MAIL_FROM") || "Command Center <onboarding@resend.dev>",
    sessionDays: Number(s("SESSION_DAYS") || 30),
  });
}

export function checkConfig(): string[] {
  const warn: string[] = [];
  if (!config.ownerEmail) warn.push("OWNER_EMAIL is not set: nobody can sign in.");
  if (!apiTokenEnabled()) warn.push("API_TOKEN is missing or weak (use 32+ random chars): bearer-token API access is disabled.");
  if (!config.xaiKey && !config.anthropicKey) warn.push("Neither XAI_API_KEY nor ANTHROPIC_API_KEY is set: Jarvis uses the simple built-in parser.");
  return warn;
}

export const apiTokenEnabled = () => config.apiToken.length >= 24 && config.apiToken !== "change-me";
