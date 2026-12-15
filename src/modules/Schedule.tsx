import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useStore } from "../store.tsx";
import { AddForm, DueChip, ItemRow, List, SectionLabel, Segmented, spring } from "../components/ui.tsx";
import { Icon } from "../components/Icons.tsx";
import { addDays, addMonths, friendlyDate, parseISO, startOfMonth, startOfWeek } from "../../shared/dates.ts";
import { choreScheduledDate, remindersFor, type Records } from "../../shared/logic.ts";
import type { RecordItem } from "../../shared/schema.ts";

interface DayItem {
  kind: string;
  label: string;
  rec: RecordItem;
}

function itemsByDay(records: Records, today: string, from: string, to: string): Map<string, DayItem[]> {
  const map = new Map<string, DayItem[]>();
  const push = (d: string | null | undefined, it: DayItem) => {
    if (!d || d < from || d > to) return;
    (map.get(d) ?? map.set(d, []).get(d)!).push(it);
  };
  for (const s of records.shifts ?? []) push(s.due_date, { kind: String(s.shift_type ?? "day"), label: s.shift_type === "off" ? "Off" : `${s.shift_type}${s.start_time ? ` ${s.start_time}` : ""}`, rec: s });
  for (const e of records.events ?? []) if (!e.done) push(e.due_date, { kind: "event", label: `${e.time ? e.time + " " : ""}${e.title}`, rec: e });
  for (const b of [...(records.bills ?? []), ...(records.debts ?? [])]) if (!b.done) push(b.due_date, { kind: "bill", label: b.title, rec: b });
  for (const c of records.chores ?? []) if (!c.done) push(choreScheduledDate(records, c, today), { kind: "chore", label: c.title, rec: c });
  for (const t of records.tasks ?? []) if (!t.done) push(t.due_date, { kind: "event", label: t.title, rec: t });
  for (const m of records.maintenance ?? []) push(m.due_date, { kind: "chore", label: m.title, rec: m });
  return map;
}

export function ScheduleModule({ expanded }: { expanded: boolean }) {
  const { records, today } = useStore();
  if (!expanded) return <Agenda records={records} today={today} />;
  return <Calendar />;
}

function Agenda({ records, today }: { records: Records; today: string }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const map = useMemo(() => itemsByDay(records, today, today, addDays(today, 6)), [records, today]);
  const reminders = remindersFor(records, today).filter((r) => r.daysAway > 0);
  return (
    <div>
      {reminders.length > 0 && (
        <div className="row-flex" style={{ marginBottom: 8 }}>
          {reminders.map((r) => (
            <span key={r.event.id} className="chip orange">
              ⏰ {r.event.title} · {friendlyDate(r.event.due_date, today)}
            </span>
          ))}
        </div>
      )}
      {days.map((d) => {
        const items = map.get(d) ?? [];
        return (
          <div key={d} className="row-main" style={{ alignItems: "flex-start", minHeight: 0, padding: "6px 4px" }}>
            <div style={{ width: 74, flex: "none", fontSize: 13, color: d === today ? "var(--accent)" : "var(--text-2)", fontWeight: 600 }}>{friendlyDate(d, today)}</div>
            <div className="row-flex" style={{ gap: 5, flex: 1 }}>
              {items.length ? items.map((it, i) => <span key={i} className={`pill k-${it.kind}`} style={{ fontSize: 12, padding: "3px 7px" }}>{it.label}</span>) : <span className="faint" style={{ fontSize: 13 }}>Free</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Calendar() {
  const store = useStore();
  const { records, today } = store;
  const [view, setView] = useState<"month" | "week">(() => (window.innerWidth < 760 ? "week" : "month"));
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [repeat, setRepeat] = useState(1);

  const start = view === "month" ? startOfWeek(startOfMonth(cursor)) : startOfWeek(cursor);
  const count = view === "month" ? 42 : 7;
  const days = Array.from({ length: count }, (_, i) => addDays(start, i));
  const map = useMemo(() => itemsByDay(records, today, days[0], days[days.length - 1]), [records, today, days[0]]);
  const month = parseISO(cursor).getUTCMonth();
  const title = parseISO(cursor).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

  const move = (n: number) => setCursor(view === "month" ? addMonths(startOfMonth(cursor), n) : addDays(cursor, 7 * n));
  const selShift = (records.shifts ?? []).find((s) => s.due_date === selected);
  const selEvents = (records.events ?? []).filter((e) => e.due_date === selected);
  const selOther = (map.get(selected) ?? []).filter((i) => i.rec.collection !== "shifts" && i.rec.collection !== "events").map((i) => i.rec);

  const setShift = async (type: string) => {
    for (let w = 0; w < repeat; w++) {
      const d = addDays(selected, w * 7);
      const existing = (records.shifts ?? []).find((s) => s.due_date === d);
      if (existing) await store.update("shifts", existing.id, { shift_type: type, title: `${type[0].toUpperCase()}${type.slice(1)} shift` });
      else await store.create("shifts", { due_date: d, shift_type: type });
    }
    store.notify(`Set ${type} shift on ${friendlyDate(selected, today)}${repeat > 1 ? ` + ${repeat - 1} more weeks` : ""}`);
  };

  return (
    <div>
      <div className="cal-head">
        <button className="icon-btn sm" onClick={() => move(-1)} aria-label="Previous">
          <Icon name="chevL" size={16} />
        </button>
        <div className="title">{view === "month" ? title : `Week of ${friendlyDate(start, today)}`}</div>
        <button className="icon-btn sm" onClick={() => move(1)} aria-label="Next">
          <Icon name="chevR" size={16} />
        </button>
        <button className="btn sm ghost" onClick={() => { setCursor(today); setSelected(today); }}>Today</button>
        <div style={{ flex: 1 }} />
        <Segmented id="calview" value={view} onChange={setView} options={[{ value: "month", label: "Month" }, { value: "week", label: "Week" }]} />
      </div>
      <div className={`cal ${view}`}>
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="dow">{d}</div>)}
        {days.map((d) => {
          const items = map.get(d) ?? [];
          const max = view === "month" ? 3 : 8;
          return (
            <motion.button
              key={d}
              whileTap={{ scale: 0.96 }}
              transition={spring}
              className={`day ${d === today ? "today" : ""} ${d === selected ? "selected" : ""} ${view === "month" && parseISO(d).getUTCMonth() !== month ? "other" : ""}`}
              onClick={() => setSelected(d)}
            >
              <span className="num">{parseISO(d).getUTCDate()}</span>
              {items.slice(0, max).map((it, i) => <span key={i} className={`pill k-${it.kind}`}>{it.label}</span>)}
              {items.length > max && <span className="faint" style={{ fontSize: 10 }}>+{items.length - max}</span>}
            </motion.button>
          );
        })}
      </div>

      <div className="two-col mt">
        <div>
          <SectionLabel>{parseISO(selected).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}</SectionLabel>
          <div className="row-flex">
            <span className="muted" style={{ fontSize: 13 }}>Shift:</span>
            {["day", "swing", "night", "off"].map((t) => (
              <button key={t} className={`btn sm ${selShift?.shift_type === t ? "primary" : ""}`} onClick={() => setShift(t)}>
                {t}
              </button>
            ))}
            {selShift && (
              <button className="btn sm ghost danger" onClick={() => store.remove("shifts", selShift.id)}>
                Clear
              </button>
            )}
          </div>
          <div className="row-flex mt">
            <span className="muted" style={{ fontSize: 13 }}>Repeat weekly for</span>
            <select className="input" style={{ width: 90, padding: "5px 8px" }} value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
              {[1, 2, 4, 8, 12, 26].map((n) => <option key={n} value={n}>{n === 1 ? "just this" : `${n} wks`}</option>)}
            </select>
          </div>
          {selShift && <div className="mt"><ItemRow item={selShift} noCheck sub={[selShift.start_time && `${selShift.start_time}–${selShift.end_time ?? ""}`, selShift.location].filter(Boolean).join(" · ") || "Tap to set times"} /></div>}
          {selOther.length > 0 && (
            <>
              <SectionLabel>Also due</SectionLabel>
              <List items={selOther} empty="" render={(r) => <ItemRow item={r} />} />
            </>
          )}
        </div>
        <div>
          <SectionLabel count={selEvents.length}>Events</SectionLabel>
          <List items={selEvents} empty="No events this day." render={(e) => <ItemRow item={e} sub={[e.kind, e.time, e.location].filter(Boolean).join(" · ")} />} />
          <AddForm key={selected} collection="events" initial={{ due_date: selected }} label="New event or reminder" />
        </div>
      </div>

      <SectionLabel>Upcoming events</SectionLabel>
      <List
        items={(records.events ?? []).filter((e) => !e.done && e.due_date && e.due_date >= today).slice(0, 12)}
        empty="Nothing scheduled."
        render={(e) => <ItemRow item={e} sub={[e.time, e.location, e.remind_days ? `reminds ${e.remind_days} days before` : null].filter(Boolean).join(" · ")} right={<DueChip date={e.due_date} today={today} />} />}
      />
    </div>
  );
}
