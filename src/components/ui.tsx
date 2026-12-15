import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "./Icons.tsx";
import { api, timeAgo } from "../api.ts";
import { useStore } from "../store.tsx";
import { COLLECTION_MAP, type ActivityEntry, type FieldDef, type RecordItem } from "../../shared/schema.ts";
import { friendlyDate, diffDays } from "../../shared/dates.ts";

export const spring = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 } as const;
export const softSpring = { type: "spring", stiffness: 260, damping: 30 } as const;

// ── Panel ──────────────────────────────────────────────────────────────────
export function Panel(props: {
  id: string;
  title: string;
  icon: string;
  collections: string[];
  className?: string;
  expanded?: boolean;
  onExpand?: () => void;
  onClose?: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { updatedFor } = useStore();
  const updated = updatedFor(props.collections);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <motion.section
      transition={{ ...softSpring, opacity: { duration: 0.18 } }}
      className={`panel glass ${props.className ?? ""}`}
      initial={props.expanded ? { opacity: 0, scale: 0.96, y: 20 } : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, y: 12 }}
      onClick={props.expanded ? (e) => e.stopPropagation() : undefined}
      aria-label={props.title}
    >
      <div className="panel-head">
        <div className="panel-icon">
          <Icon name={props.icon} size={17} />
        </div>
        <div className="panel-title">{props.title}</div>
        <div className="spacer" />
        {props.actions}
        <span className="stamp" title={updated ? new Date(updated).toLocaleString() : undefined}>
          Updated {timeAgo(updated)}
        </span>
        {props.onExpand && (
          <button className="icon-btn sm" onClick={props.onExpand} aria-label={`Open ${props.title}`}>
            <Icon name="expand" size={14} />
          </button>
        )}
        {props.onClose && (
          <button className="icon-btn sm" onClick={props.onClose} aria-label="Close">
            <Icon name="close" size={15} />
          </button>
        )}
      </div>
      {props.children}
    </motion.section>
  );
}

export function SectionLabel({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <div className="section-label">
      {children}
      {count !== undefined && <span className="count">{count}</span>}
    </div>
  );
}

// ── Checkbox ───────────────────────────────────────────────────────────────
export function Check({ on, onChange, color, label }: { on: boolean; onChange: () => void; color?: "green"; label: string }) {
  return (
    <motion.button
      className={`check ${on ? "on" : ""} ${color ?? ""}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      aria-pressed={on}
      aria-label={label}
      whileTap={{ scale: 0.82 }}
      transition={spring}
    >
      <AnimatePresence>
        {on && (
          <motion.svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.3, opacity: 0 }} transition={spring}>
            <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.25 }} />
          </motion.svg>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

export function DueChip({ date, today, label }: { date: string | null | undefined; today: string; label?: string }) {
  if (!date) return null;
  const n = diffDays(date, today);
  const cls = n < 0 ? "red" : n <= 1 ? "orange" : n <= 7 ? "blue" : "";
  return (
    <span className={`chip ${cls}`}>
      {label ? `${label} ` : ""}
      {n < 0 ? `${-n}d overdue` : friendlyDate(date, today)}
    </span>
  );
}

export function Segmented<T extends string>({ value, options, onChange, id }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; id: string }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button key={o.value} className={value === o.value ? "active" : ""} onClick={() => onChange(o.value)} role="tab" aria-selected={value === o.value}>
          {value === o.value && <motion.span layoutId={`seg-${id}`} className="seg-thumb" transition={spring} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ── Record form (schema-driven) ────────────────────────────────────────────
export function FieldInput({ field, value, onChange }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const { records } = useStore();
  const v = value ?? "";
  switch (field.type) {
    case "longtext":
      return <textarea value={String(v)} onChange={(e) => onChange(e.target.value)} placeholder={field.hint} />;
    case "number":
    case "money":
      return <input type="number" inputMode="decimal" step="any" value={v === null ? "" : String(v)} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)} placeholder={field.hint} />;
    case "date":
      return <input type="date" value={String(v)} onChange={(e) => onChange(e.target.value || null)} />;
    case "time":
      return <input type="time" value={String(v)} onChange={(e) => onChange(e.target.value || null)} />;
    case "bool":
      return <input type="checkbox" className="toggle" checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
    case "select":
      return (
        <select value={String(v)} onChange={(e) => onChange(e.target.value)}>
          {field.options?.map((o) => (
            <option key={o} value={o}>
              {o.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      );
    case "ref":
      return (
        <select value={String(v)} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">—</option>
          {(records[field.ref!] ?? []).map((r) => (
            <option key={r.id} value={r.id}>
              {r.title}
            </option>
          ))}
        </select>
      );
    default:
      return <input type="text" value={String(v)} onChange={(e) => onChange(e.target.value)} placeholder={field.hint} />;
  }
}

export function RecordForm({
  collection,
  initial,
  onSubmit,
  onCancel,
  submitLabel = "Save",
  hide = [],
}: {
  collection: string;
  initial?: Partial<RecordItem>;
  onSubmit: (fields: Record<string, unknown>) => Promise<unknown>;
  onCancel?: () => void;
  submitLabel?: string;
  hide?: string[];
}) {
  const def = COLLECTION_MAP[collection];
  const [vals, setVals] = useState<Record<string, unknown>>(() => {
    const base: Record<string, unknown> = { title: "", due_date: null, comment: "" };
    for (const f of def.fields) base[f.name] = f.default ?? null;
    return { ...base, ...initial };
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setVals((s) => ({ ...s, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const out: Record<string, unknown> = {};
      for (const k of ["title", "due_date", "comment", ...def.fields.map((f) => f.name)]) if (!hide.includes(k)) out[k] = vals[k];
      await onSubmit(out);
    } catch {
      /* toast already shown */
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <div className="form-grid">
        <div className="field wide">
          <label>{def.titleLabel}</label>
          <input type="text" value={String(vals.title ?? "")} onChange={(e) => set("title", e.target.value)} autoFocus={!initial?.id} />
        </div>
        {def.dueLabel && !hide.includes("due_date") && (
          <div className="field">
            <label>{def.dueLabel}</label>
            <input type="date" value={String(vals.due_date ?? "")} onChange={(e) => set("due_date", e.target.value || null)} />
          </div>
        )}
        {def.fields
          .filter((f) => !hide.includes(f.name))
          .map((f) => (
            <div key={f.name} className={`field ${f.type === "longtext" ? "wide" : ""}`}>
              <label>{f.label}</label>
              <FieldInput field={f} value={vals[f.name]} onChange={(v) => set(f.name, v)} />
            </div>
          ))}
        <div className="field wide">
          <label>Comment</label>
          <textarea value={String(vals.comment ?? "")} onChange={(e) => set("comment", e.target.value)} rows={2} />
        </div>
      </div>
      <div className="form-actions">
        <button className="btn primary" disabled={busy}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

// ── Item row with expandable details (comment, due date, fields, history) ──
export function ItemRow({
  item,
  sub,
  right,
  checked,
  onToggle,
  noCheck,
}: {
  item: RecordItem;
  sub?: ReactNode;
  right?: ReactNode;
  checked?: boolean;
  onToggle?: () => void;
  noCheck?: boolean;
}) {
  const store = useStore();
  const def = COLLECTION_MAP[item.collection];
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<ActivityEntry[] | null>(null);
  const isChecked = checked ?? item.done;

  useEffect(() => {
    if (!open) return;
    api<ActivityEntry[]>(`/api/activity?record_id=${item.id}&limit=20`).then(setHistory).catch(() => setHistory([]));
  }, [open, item.id, item.updated_at]);

  const toggle =
    onToggle ??
    (() => {
      if (isChecked) store.uncomplete(item.collection, item.id).catch(() => {});
      else
        store
          .complete(item.collection, item.id)
          .then((r) => {
            const next = def.recurring && r.due_date ? ` · next ${friendlyDate(r.due_date, store.today)}` : "";
            store.notify(`${def.doneVerb}: ${r.title}${next}`, { undo: async () => void (await store.uncomplete(item.collection, item.id)) });
          })
          .catch(() => {});
    });

  return (
    <motion.div layout="position" transition={spring} className={`row ${open ? "open" : ""}`}>
      <div className="row-main">
        {def.log || noCheck ? <span className="dot" /> : <Check on={isChecked} onChange={toggle} label={`${def.doneVerb} ${item.title}`} color={item.collection === "bills" || item.collection === "debts" ? "green" : undefined} />}
        <div className="row-text" onClick={() => setOpen((o) => !o)}>
          <div className={`row-title ${isChecked && !def.recurring ? "done" : ""}`}>{item.title}</div>
          {(sub || item.comment) && <div className="row-sub">{sub ?? item.comment}</div>}
        </div>
        <div className="row-right">{right}</div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="details" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={softSpring}>
            <RecordForm
              collection={item.collection}
              initial={item}
              submitLabel="Save changes"
              onSubmit={async (f) => {
                await store.update(item.collection, item.id, f);
                store.notify(`Saved ${item.title}`);
              }}
            />
            <div className="form-actions">
              <button className="btn sm danger ghost" onClick={() => store.remove(item.collection, item.id).catch(() => {})}>
                <Icon name="trash" size={14} /> Delete
              </button>
              {item.last_done && <span className="faint" style={{ fontSize: 12.5 }}>Last done {friendlyDate(item.last_done, store.today)}</span>}
            </div>
            <div className="history">
              <div className="section-label" style={{ margin: "2px 0 4px" }}>History</div>
              {history === null ? (
                <div className="faint">Loading…</div>
              ) : history.length === 0 ? (
                <div className="faint">No history yet</div>
              ) : (
                history.map((h) => (
                  <div className="h" key={h.id}>
                    <time>{new Date(h.ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
                    <span style={{ textDecoration: h.undone_at ? "line-through" : undefined }}>
                      {h.summary} <span className="faint">· {h.source}</span>
                    </span>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ── Quick add ──────────────────────────────────────────────────────────────
export function QuickAdd({ collection, placeholder, withDate = true, extra = {} }: { collection: string; placeholder?: string; withDate?: boolean; extra?: Record<string, unknown> }) {
  const store = useStore();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const def = COLLECTION_MAP[collection];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await store.create(collection, { title: title.trim(), due_date: date || (def.recurring ? store.today : null), ...extra }).catch(() => {});
    setTitle("");
    setDate("");
  };
  return (
    <form className="quick-add" onSubmit={submit}>
      <span className="plus">
        <Icon name="plus" size={16} />
      </span>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={placeholder ?? `Add ${def.singular}…`} aria-label={`New ${def.singular}`} />
      {withDate && def.dueLabel && <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label={def.dueLabel} />}
    </form>
  );
}

export function AddForm({ collection, label, initial, hide }: { collection: string; label?: string; initial?: Partial<RecordItem>; hide?: string[] }) {
  const store = useStore();
  const [open, setOpen] = useState(false);
  const def = COLLECTION_MAP[collection];
  return (
    <div className="mt">
      {!open ? (
        <button className="btn sm" onClick={() => setOpen(true)}>
          <Icon name="plus" size={14} /> {label ?? `New ${def.singular}`}
        </button>
      ) : (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="row open" style={{ padding: 12 }}>
          <RecordForm
            collection={collection}
            initial={initial}
            hide={hide}
            submitLabel={`Add ${def.singular}`}
            onCancel={() => setOpen(false)}
            onSubmit={async (f) => {
              await store.create(collection, f);
              setOpen(false);
            }}
          />
        </motion.div>
      )}
    </div>
  );
}

export function Stat({ k, v, s, tone }: { k: string; v: ReactNode; s?: ReactNode; tone?: "pos" | "neg" }) {
  return (
    <div className="stat">
      <div className="k">{k}</div>
      <div className={`v ${tone ?? ""}`}>{v}</div>
      {s && <div className="s">{s}</div>}
    </div>
  );
}

export function Progress({ pct }: { pct: number }) {
  return (
    <div className="progress">
      <motion.div initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, pct))}%` }} transition={softSpring} />
    </div>
  );
}

export function List({ items, render, empty }: { items: RecordItem[]; render: (r: RecordItem) => ReactNode; empty: string }) {
  if (!items.length) return <div className="empty">{empty}</div>;
  return (
    <div className="rows">
      <AnimatePresence initial={false}>
        {items.map((r) => (
          <motion.div key={r.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={softSpring}>
            {render(r)}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
