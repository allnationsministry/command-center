import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "./Icons.tsx";
import { api, timeAgo } from "../api.ts";
import { useStore } from "../store.tsx";
import { COLLECTION_MAP, type ActivityEntry, type FieldDef, type RecordItem } from "../../shared/schema.ts";
import { diffDays, friendlyDate, parseLooseDate } from "../../shared/dates.ts";

export const spring = { type: "spring", stiffness: 500, damping: 38, mass: 0.8 } as const;
export const softSpring = { type: "spring", stiffness: 300, damping: 32 } as const;

export const MODULE_META: Record<string, { title: string; icon: string; color: string }> = {
  overview: { title: "Overview", icon: "grid", color: "c-gray" },
  today: { title: "Today", icon: "sun", color: "c-blue" },
  schedule: { title: "Schedule", icon: "calendar", color: "c-red" },
  money: { title: "Money", icon: "money", color: "c-green" },
  goals: { title: "Goals & Tasks", icon: "target", color: "c-orange" },
  cleaning: { title: "Cleaning", icon: "sparkle", color: "c-teal" },
  car: { title: "Car", icon: "car", color: "c-indigo" },
  fitness: { title: "Fitness", icon: "heart", color: "c-pink" },
  activity: { title: "Activity", icon: "activity", color: "c-gray" },
  settings: { title: "Settings", icon: "gear", color: "c-gray" },
};

export function Tile({ module, size = "" }: { module: string; size?: "" | "sm" }) {
  const m = MODULE_META[module];
  return (
    <span className={`tile ${size} ${m.color}`}>
      <Icon name={m.icon} size={size === "sm" ? 14 : 16} stroke={2.2} />
    </span>
  );
}

/** "07:00" → "7:00 AM" */
export function fmtTime(t: unknown): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ""));
  if (!m) return "";
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

export function Due({ date, today, prefix }: { date: string | null | undefined; today: string; prefix?: string }) {
  if (!date) return null;
  const n = diffDays(date, today);
  if (n < 0) return <span className="overdue">{n === -1 ? "Yesterday" : `${-n} days overdue`}</span>;
  return <span>{prefix ? `${prefix} ` : ""}{friendlyDate(date, today)}</span>;
}

/** Joins sub-text parts with " · ", skipping empties. */
export function Sub({ parts }: { parts: ReactNode[] }) {
  const xs = parts.filter((p) => p !== null && p !== undefined && p !== false && p !== "");
  return (
    <>
      {xs.map((p, i) => (
        <span key={i}>
          {i > 0 && " · "}
          {p}
        </span>
      ))}
    </>
  );
}

function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => set((n) => n + 1), ms);
    return () => window.clearInterval(t);
  }, [ms]);
}

// ── Widget (overview card) ──────────────────────────────────────────────────
export function Widget({ module, collections, onOpen, children }: { module: string; collections: string[]; onOpen: () => void; children: ReactNode }) {
  const { updatedFor } = useStore();
  useTick();
  const updated = updatedFor(collections);
  return (
    <motion.section className="widget" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={softSpring} aria-label={MODULE_META[module].title}>
      <div className="widget-head">
        <Tile module={module} size="sm" />
        <button className="name" onClick={onOpen}>
          {MODULE_META[module].title}
          <span className="chev">
            <Icon name="chevR" size={14} stroke={2.4} />
          </span>
        </button>
        <span className="stamp" title={updated ? `Last updated ${new Date(updated).toLocaleString()}` : undefined}>
          {updated ? `Updated ${timeAgo(updated)}` : "No updates yet"}
        </span>
      </div>
      {children}
    </motion.section>
  );
}

export function PageHead({ eyebrow, title, collections, actions }: { eyebrow?: string; title: string; collections?: string[]; actions?: ReactNode }) {
  const { updatedFor } = useStore();
  useTick();
  const updated = collections ? updatedFor(collections) : null;
  return (
    <header className="page-head">
      <div className="titles">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="large-title">{title}</h1>
        {collections && <div className="sub">{updated ? `Updated ${timeAgo(updated)}` : "No updates yet"}</div>}
      </div>
      {actions}
    </header>
  );
}

export function Section({ title, count, children, foot, action }: { title?: string; count?: number; children: ReactNode; foot?: ReactNode; action?: ReactNode }) {
  return (
    <section className="section">
      {title && (
        <div className="section-head">
          <h2>{title}</h2>
          {count !== undefined && count > 0 && <span className="count">{count}</span>}
          {action}
        </div>
      )}
      <div className="group">{children}</div>
      {foot && <div className="section-foot">{foot}</div>}
    </section>
  );
}

// ── Checkbox ────────────────────────────────────────────────────────────────
export function Check({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <motion.button
      className={`check ${on ? "on" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      aria-pressed={on}
      aria-label={label}
      whileTap={{ scale: 0.85 }}
      transition={spring}
    >
      <AnimatePresence>
        {on && (
          <motion.svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={spring}>
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </motion.svg>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, id, full }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; id: string; full?: boolean }) {
  return (
    <div className={`seg ${full ? "full" : ""}`} role="tablist">
      {options.map((o) => (
        <button key={o.value} className={value === o.value ? "active" : ""} onClick={() => onChange(o.value)} role="tab" aria-selected={value === o.value}>
          {value === o.value && <motion.span layoutId={`seg-${id}`} className="thumb" transition={spring} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ── Rows ────────────────────────────────────────────────────────────────────
export function Row({ lead, title, sub, right, onClick, chevron, done }: { lead?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; chevron?: boolean; done?: boolean }) {
  return (
    <div className={`row ${onClick ? "tappable" : ""}`} onClick={onClick} role={onClick ? "button" : undefined}>
      {lead && <div className="row-lead">{lead}</div>}
      <div className="row-body">
        <div className="row-text">
          <div className={`row-title ${done ? "done" : ""}`}>{title}</div>
          {sub && <div className="row-sub">{sub}</div>}
        </div>
        {(right || chevron) && (
          <div className="row-right">
            {right}
            {chevron && (
              <span className="chevron">
                <Icon name="chevR" size={15} stroke={2.4} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ItemRow({ item, sub, right, checked, onToggle, noCheck, lead }: { item: RecordItem; sub?: ReactNode; right?: ReactNode; checked?: boolean; onToggle?: () => void; noCheck?: boolean; lead?: ReactNode }) {
  const store = useStore();
  const def = COLLECTION_MAP[item.collection];
  const isChecked = checked ?? item.done;
  const toggle =
    onToggle ??
    (() => {
      if (isChecked) store.uncomplete(item.collection, item.id).catch(() => {});
      else
        store
          .complete(item.collection, item.id)
          .then((r) => {
            const next = def.recurring && r.due_date ? `. Next: ${friendlyDate(r.due_date, store.today)}` : "";
            store.notify(`${def.doneVerb}: ${r.title}${next}`, { undo: async () => void (await store.uncomplete(item.collection, item.id)) });
          })
          .catch(() => {});
    });
  return (
    <Row
      lead={lead ?? (def.log || noCheck ? undefined : <Check on={isChecked} onChange={toggle} label={`${def.doneVerb} ${item.title}`} />)}
      title={item.title}
      done={isChecked && !def.recurring}
      sub={sub ?? (item.comment || undefined)}
      right={right}
      onClick={() => store.openRecord(item)}
    />
  );
}

export function List({ items, render, empty, limit, onMore }: { items: RecordItem[]; render: (r: RecordItem) => ReactNode; empty?: string; limit?: number; onMore?: () => void }) {
  const [all, setAll] = useState(false);
  const cap = all ? undefined : limit;
  const shown = cap ? items.slice(0, cap) : items;
  return (
    <>
      <div className="rows">
        <AnimatePresence initial={false}>
          {shown.map((r) => (
            <motion.div key={r.id} layout="position" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={softSpring} style={{ overflow: "hidden" }}>
              {render(r)}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {!items.length && empty && <div className="empty-row">{empty}</div>}
      {cap && items.length > cap && (
        <button className="more-link" onClick={onMore ?? (() => setAll(true))}>
          Show {items.length - cap} More
        </button>
      )}
    </>
  );
}

/** Reminders-style "New item" row. A trailing date phrase becomes the due date ("Dentist fri"). */
export function AddRow({ collection, placeholder, extra = {} }: { collection: string; placeholder?: string; extra?: Record<string, unknown> }) {
  const store = useStore();
  const [text, setText] = useState("");
  const def = COLLECTION_MAP[collection];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let title = text.trim();
    if (!title) return;
    let due: string | null = null;
    if (def.dueLabel) {
      const words = title.split(/\s+/);
      for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
        const d = parseLooseDate(words.slice(-n).join(" "), store.today);
        if (d) {
          due = d;
          title = words.slice(0, -n).join(" ").replace(/\s+(on|by|due)$/i, "");
          break;
        }
      }
    }
    await store.create(collection, { title, due_date: due ?? (def.recurring ? store.today : null), ...extra }).catch(() => {});
    setText("");
  };
  return (
    <form className="add-row" onSubmit={submit}>
      <span className="row-lead">
        <span className="plus-circle">
          <Icon name="plus" size={14} stroke={3} />
        </span>
      </span>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder ?? `New ${def.singular}`} aria-label={`New ${def.singular}`} enterKeyHint="done" />
    </form>
  );
}

export function Metric({ k, v, unit, s, tone }: { k: string; v: ReactNode; unit?: string; s?: ReactNode; tone?: "green" | "red" }) {
  return (
    <div className="metric">
      <div className="k">{k}</div>
      <div className={`v ${tone ? `${tone}-text` : ""}`}>
        {v}
        {unit && <small>{unit}</small>}
      </div>
      {s && <div className="s">{s}</div>}
    </div>
  );
}

export function Bar({ pct, color }: { pct: number; color?: string }) {
  return (
    <div className="bar">
      <motion.div initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, pct))}%` }} transition={softSpring} style={color ? { background: color } : undefined} />
    </div>
  );
}

export function Ring({ pct, size = 26, color = "var(--blue)" }: { pct: number; size?: number; color?: string }) {
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flex: "none", transform: "rotate(-90deg)" }} aria-label={`${pct}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fill)" strokeWidth="3.5" />
      <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(100, pct)) / 100) }} transition={softSpring} />
    </svg>
  );
}

// ── Record sheet (create / edit), Settings-style grouped form ──────────────
function FieldControl({ field, value, onChange }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const { records } = useStore();
  const v = value ?? "";
  switch (field.type) {
    case "number":
    case "money":
      return <input className="row-input" type="number" inputMode="decimal" step="any" value={v === null ? "" : String(v)} placeholder={field.type === "money" ? "$0.00" : field.hint ?? "None"} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)} />;
    case "date":
      return <input className="pill-input" type="date" value={String(v)} onChange={(e) => onChange(e.target.value || null)} />;
    case "time":
      return <input className="pill-input" type="time" value={String(v)} onChange={(e) => onChange(e.target.value || null)} />;
    case "bool":
      return <input type="checkbox" className="switch" checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
    case "select":
    case "ref":
      return (
        <span className="select-wrap">
          <select className="row-input" value={String(v)} onChange={(e) => onChange(e.target.value || null)}>
            {field.type === "ref" && <option value="">None</option>}
            {field.type === "ref"
              ? (records[field.ref!] ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))
              : field.options?.map((o) => (
                  <option key={o} value={o}>
                    {o.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}
                  </option>
                ))}
          </select>
          <Icon name="updown" size={13} stroke={2.2} />
        </span>
      );
    default:
      return <input className="row-input" type="text" value={String(v)} placeholder={field.hint ?? "None"} onChange={(e) => onChange(e.target.value)} />;
  }
}

export function RecordSheet() {
  const store = useStore();
  const s = store.sheet;
  return (
    <AnimatePresence>
      {s && (
        <>
          <motion.div key="bd" className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={store.closeSheet} />
          <div className="sheet-pos" key="pos">
            <SheetBody key={s.record?.id ?? `new-${s.collection}`} />
          </div>
        </>
      )}
    </AnimatePresence>
  );
}

function SheetBody() {
  const store = useStore();
  const s = store.sheet!;
  const def = COLLECTION_MAP[s.collection];
  const rec = s.record ? (store.records[s.collection]?.find((r) => r.id === s.record!.id) ?? s.record) : undefined;
  const [vals, setVals] = useState<Record<string, unknown>>(() => {
    const base: Record<string, unknown> = { title: "", due_date: null, comment: "" };
    for (const f of def.fields) base[f.name] = f.default ?? null;
    return { ...base, ...s.initial, ...rec };
  });
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<ActivityEntry[] | null>(null);
  const mobile = typeof window !== "undefined" && window.innerWidth < 900;
  const set = (k: string, v: unknown) => setVals((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (rec) api<ActivityEntry[]>(`/api/activity?record_id=${rec.id}&limit=25`).then(setHistory).catch(() => setHistory([]));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && store.closeSheet();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true);
    try {
      const out: Record<string, unknown> = {};
      for (const k of ["title", "due_date", "comment", ...def.fields.map((f) => f.name)]) out[k] = vals[k];
      if (rec) await store.update(s.collection, rec.id, out);
      else await store.create(s.collection, out);
      store.closeSheet();
    } catch {
      /* toast shown */
    } finally {
      setBusy(false);
    }
  };

  const longFields = def.fields.filter((f) => f.type === "longtext");
  const shortFields = def.fields.filter((f) => f.type !== "longtext");
  const cap = (x: string) => x.replace(/^./, (c) => c.toUpperCase());

  return (
    <motion.div
      className="sheet"
      role="dialog"
      aria-modal
      aria-label={rec ? rec.title : `New ${def.singular}`}
      initial={mobile ? { y: "100%" } : { opacity: 0, scale: 0.96, y: 10 }}
      animate={mobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
      exit={mobile ? { y: "100%" } : { opacity: 0, scale: 0.97 }}
      transition={mobile ? { type: "spring", stiffness: 380, damping: 40 } : spring}
    >
      <div className="grabber" />
      <div className="sheet-bar">
        <button className="text-btn l" onClick={store.closeSheet}>
          Cancel
        </button>
        <div className="title">{rec ? "Details" : `New ${cap(def.singular)}`}</div>
        <button className="text-btn bold r" onClick={save} disabled={busy || (!rec && !String(vals.title ?? "").trim() && def.key !== "shifts" && !def.log)}>
          {rec ? "Done" : "Add"}
        </button>
      </div>
      <div className="sheet-body">
        <div className="section">
          <div className="group">
            <input className="title-input" value={String(vals.title ?? "")} onChange={(e) => set("title", e.target.value)} placeholder={def.titleLabel} autoFocus={!rec && !mobile} />
            <textarea className="notes-input" value={String(vals.comment ?? "")} onChange={(e) => set("comment", e.target.value)} placeholder="Notes" />
          </div>
        </div>

        <div className="section">
          <div className="group">
            {def.dueLabel && (
              <div className="field-row">
                <span className="label">{def.dueLabel}</span>
                <span className="ctrl">
                  <input className="pill-input" type="date" value={String(vals.due_date ?? "")} onChange={(e) => set("due_date", e.target.value || null)} />
                </span>
              </div>
            )}
            {shortFields.map((f) => (
              <div className="field-row" key={f.name}>
                <span className="label">{f.label}</span>
                <span className="ctrl">
                  <FieldControl field={f} value={vals[f.name]} onChange={(v) => set(f.name, v)} />
                </span>
              </div>
            ))}
            {longFields.map((f) => (
              <label className="field-row stack" key={f.name}>
                <span className="label">{f.label}</span>
                <textarea value={String(vals[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} placeholder={f.hint} />
              </label>
            ))}
          </div>
        </div>

        {rec && (
          <>
            <div className="section">
              <div className="section-head">
                <h2>History</h2>
              </div>
              <div className="group">
                {history === null ? (
                  <div className="empty-row">Loading…</div>
                ) : history.length === 0 ? (
                  <div className="empty-row">No history yet</div>
                ) : (
                  history.map((h) => (
                    <div className="hist" key={h.id}>
                      <time>{new Date(h.ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
                      <span className={h.undone_at ? "undone" : undefined}>
                        {h.summary}
                        <span className="faint"> · {h.source}</span>
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="section-foot">Created {timeAgo(rec.created_at)}{rec.last_done ? ` · last done ${friendlyDate(rec.last_done, store.today)}` : ""}</div>
            </div>
            <div className="section">
              <div className="group">
                <button
                  className="danger-row"
                  onClick={() => {
                    store.closeSheet();
                    store.remove(s.collection, rec.id).catch(() => {});
                  }}
                >
                  Delete {cap(def.singular)}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}
