import { useEffect, useState } from "react";
import { api, timeAgo } from "../api.ts";
import { useStore } from "../store.tsx";
import { Icon } from "../components/Icons.tsx";
import type { ActivityEntry } from "../../shared/schema.ts";

export function ActivityModule({ expanded }: { expanded: boolean }) {
  const store = useStore();
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [more, setMore] = useState(true);
  const limit = expanded ? 60 : 8;
  const stamp = store.state ? JSON.stringify(store.state.updated) : "";

  useEffect(() => {
    api<ActivityEntry[]>(`/api/activity?limit=${limit}`).then((a) => {
      setItems(a);
      setMore(a.length === limit);
    }).catch(() => {});
  }, [limit, stamp]);

  const loadMore = async () => {
    const next = await api<ActivityEntry[]>(`/api/activity?limit=60&before=${items[items.length - 1].id}`);
    setItems((s) => [...s, ...next]);
    setMore(next.length === 60);
  };

  const undo = async (a: ActivityEntry) => {
    await api(`/api/activity/${a.id}/undo`, { body: {} }).then(() => store.notify(`Undid: ${a.summary}`)).catch((e) => store.notify(e.message, { error: true }));
    await store.refresh();
  };

  if (!items.length) return <div className="empty">Every change, from you, Jarvis or the API, shows up here.</div>;
  return (
    <div>
      {items.map((a) => (
        <div key={a.id} className="act">
          <span className={`src ${a.source}`}>{a.source}</span>
          <div className="body">
            <div className={`what ${a.undone_at ? "undone" : ""}`}>{a.summary}</div>
            <div className="when">
              {timeAgo(a.ts)}
              {a.actor && a.actor !== "owner" ? ` · ${a.actor}` : ""}
              {a.collection ? ` · ${a.collection}` : ""}
            </div>
          </div>
          {!a.undone_at && a.action !== "undo" && (
            <button className="btn sm ghost" onClick={() => undo(a)} title="Undo this change (and anything made with it)">
              <Icon name="undo" size={14} /> Undo
            </button>
          )}
        </div>
      ))}
      {expanded && more && (
        <button className="btn sm mt" onClick={loadMore}>
          Load more
        </button>
      )}
    </div>
  );
}
