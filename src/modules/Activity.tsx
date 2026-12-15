import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { useStore } from "../store.tsx";
import { PageHead, Section } from "../components/ui.tsx";
import { COLLECTION_MAP, type ActivityEntry } from "../../shared/schema.ts";

const SOURCE: Record<string, string> = { web: "App", jarvis: "Jarvis", api: "API", import: "Import", system: "System" };
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA");
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
};

export function ActivityPage() {
  const store = useStore();
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [more, setMore] = useState(false);
  const stamp = store.state ? JSON.stringify(store.state.updated) : "";

  useEffect(() => {
    api<ActivityEntry[]>("/api/activity?limit=80")
      .then((a) => {
        setItems(a);
        setMore(a.length === 80);
      })
      .catch(() => {});
  }, [stamp]);

  const loadMore = async () => {
    const next = await api<ActivityEntry[]>(`/api/activity?limit=80&before=${items[items.length - 1].id}`);
    setItems((s) => [...s, ...next]);
    setMore(next.length === 80);
  };

  const undo = async (a: ActivityEntry) => {
    await api(`/api/activity/${a.id}/undo`, { body: {} })
      .then(() => store.notify(`Undid: ${a.summary}`))
      .catch((e) => store.notify(e.message, { error: true }));
    await store.refresh();
  };

  const groups: { key: string; label: string; items: ActivityEntry[] }[] = [];
  for (const a of items) {
    const k = dayKey(a.ts);
    if (groups[groups.length - 1]?.key !== k) groups.push({ key: k, label: dayLabel(a.ts), items: [] });
    groups[groups.length - 1].items.push(a);
  }

  return (
    <>
      <PageHead title="Activity" />
      {!items.length && (
        <Section>
          <div className="empty-row">Every change, from you, Jarvis or the API, shows up here.</div>
        </Section>
      )}
      {groups.map((g) => (
        <Section key={g.key} title={g.label}>
          <div className="rows">
            {g.items.map((a) => (
              <div key={a.id} className="row">
                <div className="row-lead">
                  <span className={`src-dot src-${a.source}`} title={SOURCE[a.source] ?? a.source} />
                </div>
                <div className="row-body">
                  <div className="row-text">
                    <div className={`row-title ${a.undone_at ? "undone" : ""}`}>{a.summary}</div>
                    <div className="row-sub">
                      {new Date(a.ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                      {" · "}
                      {SOURCE[a.source] ?? a.source}
                      {a.actor && a.actor !== "owner" ? ` (${a.actor})` : ""}
                      {a.collection && COLLECTION_MAP[a.collection] ? ` · ${COLLECTION_MAP[a.collection].label}` : ""}
                      {a.undone_at ? " · Undone" : ""}
                    </div>
                  </div>
                  {!a.undone_at && a.action !== "undo" && (
                    <div className="row-right">
                      <button className="text-btn" onClick={() => undo(a)} title="Undo this change and anything made with it">
                        Undo
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Section>
      ))}
      {more && (
        <button className="btn" style={{ display: "block", margin: "0 auto" }} onClick={loadMore}>
          Load More
        </button>
      )}
    </>
  );
}
