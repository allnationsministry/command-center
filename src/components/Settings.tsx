import { useEffect, useRef, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { api, timeAgo } from "../api.ts";
import { useStore } from "../store.tsx";
import { Icon } from "./Icons.tsx";
import { SectionLabel } from "./ui.tsx";
import { COLLECTIONS } from "../../shared/schema.ts";

interface Passkey {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export function Settings({ onLogout }: { onLogout: () => void }) {
  const store = useStore();
  const [keys, setKeys] = useState<Passkey[]>([]);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const file = useRef<HTMLInputElement>(null);
  const load = () => api<Passkey[]>("/auth/passkeys").then(setKeys).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const addPasskey = async () => {
    try {
      const options = await api<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/auth/passkey/register/options", { body: {} });
      const response = await startRegistration({ optionsJSON: options });
      const name = /iPhone|iPad/.test(navigator.userAgent) ? "iPhone" : /Mac/.test(navigator.userAgent) ? "Mac" : "This device";
      await api("/auth/passkey/register/verify", { body: { response, name } });
      store.notify("Passkey added. Next time, sign in with Face ID / Touch ID.");
      load();
    } catch (e) {
      store.notify((e as Error).name === "NotAllowedError" ? "Cancelled." : (e as Error).message, { error: true });
    }
  };

  const doImport = async (f: File) => {
    try {
      const json = JSON.parse(await f.text());
      if (mode === "replace" && !confirm("Replace mode deletes existing items in every collection included in the file (you can undo from the Activity log). Continue?")) return;
      const r = await api<{ stats: Record<string, { created: number; updated: number; deleted: number }> }>(`/api/import?mode=${mode}`, { body: json });
      const total = Object.values(r.stats).reduce((s, x) => s + x.created + x.updated, 0);
      store.notify(`Imported ${total} items.`);
      await store.refresh();
    } catch (e) {
      store.notify(`Import failed: ${(e as Error).message}`, { error: true });
    }
  };

  const origin = location.origin;
  return (
    <div className="two-col">
      <div>
        <SectionLabel>Sign-in</SectionLabel>
        {keys.map((k) => (
          <div key={k.id} className="row-main">
            <Icon name="key" size={16} />
            <div className="row-text">
              <div className="row-title">{k.name}</div>
              <div className="row-sub">Added {timeAgo(k.created_at)} · last used {timeAgo(k.last_used_at)}</div>
            </div>
            <button className="btn sm ghost danger" onClick={() => confirm("Remove this passkey?") && api(`/auth/passkeys/${encodeURIComponent(k.id)}`, { method: "DELETE" }).then(load)}>
              Remove
            </button>
          </div>
        ))}
        {!keys.length && <div className="empty">No passkeys yet. Add one so you can sign in with Face ID or Touch ID.</div>}
        <div className="form-actions">
          <button className="btn primary" onClick={addPasskey}>
            <Icon name="key" size={15} /> Add passkey on this device
          </button>
        </div>
        <div className="form-actions">
          <button className="btn" onClick={() => api("/auth/logout", { body: {} }).then(onLogout)}>
            <Icon name="logout" size={15} /> Sign out
          </button>
          <button className="btn ghost danger" onClick={() => confirm("Sign out on every device?") && api("/auth/logout-everywhere", { body: {} }).then(onLogout)}>
            Sign out everywhere
          </button>
        </div>

        <SectionLabel>Data</SectionLabel>
        <div className="form-actions">
          <a className="btn" href="/api/export?activity=1">
            <Icon name="download" size={15} /> Export all (JSON)
          </a>
          <button className="btn" onClick={() => file.current?.click()}>
            <Icon name="upload" size={15} /> Import JSON
          </button>
          <select className="input" style={{ width: "auto", padding: "6px 10px" }} value={mode} onChange={(e) => setMode(e.target.value as "merge" | "replace")}>
            <option value="merge">merge</option>
            <option value="replace">replace</option>
          </select>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
        </div>
        <p className="faint" style={{ fontSize: 12.5 }}>Times use the server time zone: {store.state?.timezone}.</p>
      </div>
      <div>
        <SectionLabel>AI assistant API</SectionLabel>
        <p className="muted" style={{ fontSize: 13.5, marginTop: 0 }}>
          Give your outside assistant the base URL and the <code>API_TOKEN</code> server secret. Requests use <code>Authorization: Bearer &lt;token&gt;</code>; add <code>X-Actor: name</code> to label changes in the activity log.
        </p>
        <div className="code">{`GET    ${origin}/api/summary          (morning brief; ?format=text)
GET    ${origin}/api/state            (everything)
GET    ${origin}/api/<collection>
POST   ${origin}/api/<collection>
GET    ${origin}/api/<collection>/<id> (with history)
PATCH  ${origin}/api/<collection>/<id>
DELETE ${origin}/api/<collection>/<id>
POST   ${origin}/api/<collection>/<id>/complete  {amount?, mileage?, date?}
POST   ${origin}/api/jarvis           {text}
POST   ${origin}/api/import           {collections:{...}}  (?mode=replace)
GET    ${origin}/api/export
GET    ${origin}/api/activity         POST /api/activity/<id>/undo
GET    ${origin}/api/schema`}</div>
        <p className="faint" style={{ fontSize: 12.5 }}>Collections: {COLLECTIONS.map((c) => c.key).join(", ")}</p>
      </div>
    </div>
  );
}
