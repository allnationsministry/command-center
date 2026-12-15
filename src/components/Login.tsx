import { useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { api } from "../api.ts";
import { Icon } from "./Icons.tsx";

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
      setMsg((e as Error).name === "NotAllowedError" ? "Passkey sign-in was cancelled." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const magic = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ message: string }>("/auth/magic/request", { body: { email } });
      setMsg(r.message + (status.emailDelivery === "server-log" ? " (Email isn't configured, so check the server log for the link.)" : ""));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-card glass">
        <div className="reactor" />
        <h1>Command Center</h1>
        <p>Private. Sign in to continue.</p>
        {status.passkeys > 0 && (
          <button className="btn primary" onClick={passkey} disabled={busy}>
            <Icon name="key" size={16} /> Sign in with passkey
          </button>
        )}
        {status.passkeys > 0 && <div className="divider">or</div>}
        {!status.ownerConfigured ? (
          <div className="note">Set OWNER_EMAIL on the server to enable sign-in.</div>
        ) : (
          <form onSubmit={magic}>
            <input className="input" type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <button className={`btn ${status.passkeys > 0 ? "" : "primary"}`} disabled={busy || !email}>
              Email me a sign-in link
            </button>
          </form>
        )}
        {msg && <div className="note">{msg}</div>}
      </div>
    </div>
  );
}
