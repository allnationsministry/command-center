import { useEffect, useRef, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { api, timeAgo } from "../api.ts";
import { useStore } from "../store.tsx";
import { Icon } from "./Icons.tsx";
import { PageHead, Row, Section, Segmented } from "./ui.tsx";
import { COLLECTIONS } from "../../shared/schema.ts";

interface Passkey {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

const Glyph = ({ name, color }: { name: string; color: string }) => (
  <span className={`tile sm ${color}`}>
    <Icon name={name} size={14} stroke={2.2} />
  </span>
);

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
      store.notify("Passkey added. Next time, sign in with Face ID or Touch ID.");
      load();
    } catch (e) {
      store.notify((e as Error).name === "NotAllowedError" ? "Cancelled." : (e as Error).message, { error: true });
    }
  };

  const doImport = async (f: File) => {
    try {
      const json = JSON.parse(await f.text());
      if (mode === "replace" && !confirm("Replace deletes existing items in every collection included in the file. You can undo it from Activity. Continue?")) return;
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
    <>
      <PageHead title="Settings" />
      <div className="two-col">
        <div>
          <Section title="Passkeys" foot="Passkeys let you sign in with Face ID or Touch ID instead of an email link.">
            <div className="rows">
              {keys.map((k) => (
                <Row
                  key={k.id}
                  lead={<Glyph name="key" color="c-gray" />}
                  title={k.name}
                  sub={`Added ${timeAgo(k.created_at)} · Last used ${timeAgo(k.last_used_at)}`}
                  right={
                    <button className="text-btn danger" onClick={() => confirm(`Remove the passkey “${k.name}”?`) && api(`/auth/passkeys/${encodeURIComponent(k.id)}`, { method: "DELETE" }).then(load)}>
                      Remove
                    </button>
                  }
                />
              ))}
            </div>
            <button className="action-row" onClick={addPasskey}>
              Add Passkey on This Device
            </button>
          </Section>

          <Section title="Data" foot={`Dates follow the server time zone (${store.state?.timezone ?? "—"}). Replace deletes existing items in the collections the file includes.`}>
            <a className="action-row" href="/api/export?activity=1">
              Export All Data (JSON)
            </a>
            <div className="field-row">
              <span className="label">Import mode</span>
              <span className="ctrl">
                <Segmented id="import-mode" value={mode} onChange={setMode} options={[{ value: "merge", label: "Merge" }, { value: "replace", label: "Replace" }]} />
              </span>
            </div>
            <button className="action-row" onClick={() => file.current?.click()}>
              Import JSON…
            </button>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
          </Section>

          <Section>
            <button className="danger-row" onClick={() => api("/auth/logout", { body: {} }).then(onLogout)}>
              Sign Out
            </button>
            <button className="danger-row" onClick={() => confirm("Sign out on every device?") && api("/auth/logout-everywhere", { body: {} }).then(onLogout)}>
              Sign Out of All Devices
            </button>
          </Section>
        </div>
        <div>
          <Section
            title="Assistant API"
            foot={
              <>
                Give your assistant this address and the API_TOKEN server secret. Send it as <code>Authorization: Bearer …</code>, and add <code>X-Actor: name</code> to label changes in Activity.
              </>
            }
          >
            <Row title="Base URL" right={<span className="value">{origin}</span>} />
            <div className="code-block">{`GET    /api/summary          morning brief (?format=text)
GET    /api/state            everything
GET    /api/<collection>
POST   /api/<collection>
GET    /api/<collection>/<id>  with history
PATCH  /api/<collection>/<id>
DELETE /api/<collection>/<id>
POST   /api/<collection>/<id>/complete
POST   /api/jarvis           {text}
POST   /api/import           (?mode=replace)
GET    /api/export
GET    /api/activity
POST   /api/activity/<id>/undo`}</div>
          </Section>
          <Section title="Collections" foot="Each is available at /api/<name>.">
            <div className="code-block">{COLLECTIONS.map((c) => c.key).join("  ")}</div>
          </Section>
        </div>
      </div>
    </>
  );
}
