import { useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { motion } from "framer-motion";
import { api } from "../api.ts";
import { softSpring } from "./ui.tsx";

export function Login({ status, onDone }: { status: { passkeys: number; ownerConfigured: boolean; emailDelivery: string }; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(() => (new URLSearchParams(location.search).get("login") === "expired" ? "That link expired or was already used. Request a new one." : null));
  const [busy, setBusy] = useState(false);

  const passkey = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const options = await api<Parameters<typeof startAuthentication>[0]["optionsJSON"]>("/auth/passkey/login/options", { body: {} });
      const response = await startAuthentication({ optionsJSON: options });
      await api("/auth/passkey/login/verify", { body: { response } });
      onDone();
    } catch (e) {
      setMsg((e as Error).name === "NotAllowedError" ? "Sign-in was cancelled." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const magic = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ message: string }>("/auth/magic/request", { body: { email } });
      setMsg(r.message + (status.emailDelivery === "server-log" ? " Email isn't configured, so the link is in the server log." : ""));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hasKey = status.passkeys > 0;
  return (
    <div className="login">
      <motion.div className="login-card" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={softSpring}>
        <img className="app-icon" src="/icons/icon-192.png" alt="" />
        <h1>Command Center</h1>
        <p>Sign in to continue.</p>
        {hasKey && (
          <button className="btn filled large" onClick={passkey} disabled={busy}>
            Sign in with Passkey
          </button>
        )}
        {hasKey && <div className="or">or</div>}
        {!status.ownerConfigured ? (
          <div className="note">Set OWNER_EMAIL on the server to enable sign-in.</div>
        ) : (
          <form onSubmit={magic}>
            <input className="form-input" type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="Email" />
            <button className={`btn large ${hasKey ? "" : "filled"}`} disabled={busy || !email}>
              Continue with Email
            </button>
          </form>
        )}
        {msg && <div className="note">{msg}</div>}
      </motion.div>
    </div>
  );
}
