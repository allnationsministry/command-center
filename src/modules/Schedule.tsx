import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useStore } from "../store.tsx";
import { Due, ItemRow, List, PageHead, Section, Segmented, Sub, fmtTime, spring } from "../components/ui.tsx";
import { Icon } from "../components/Icons.tsx";
import { addDays, addMonths, friendlyDate, parseISO, startOfMonth, startOfWeek } from "../../shared/dates.ts";
import { choreScheduledDate, type Records } from "../../shared/logic.ts";
import type { RecordItem } from "../../shared/schema.ts";

interface DayItem {
  kind: "event" | "bill" | "chore" | "task";
  rec: RecordItem;
}
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

function index(records: Records, today: string, from: string, to: string) {
  const items = new Map<string, DayItem[]>();
  const shifts = new Map<string, RecordItem>();
  const push = (d: string | null | undefined, it: DayItem) => {
    if (!d || d < from || d > to) return;
    (items.get(d) ?? items.set(d, []).get(d)!).push(it);
  };
  for (const s of records.shifts ?? []) if (s.due_date && s.due_date >= from && s.due_date <= to) shifts.set(s.due_date, s);
  for (const e of records.events ?? []) if (!e.done) push(e.due_date, { kind: "event", rec: e });
  for (const b of [...(records.bills ?? []), ...(records.debts ?? [])]) if (!b.done) push(b.due_date, { kind: "bill", rec: b });
  for (const c of records.chores ?? []) if (!c.done) push(choreScheduledDate(records, c, today), { kind: "chore", rec: c });
  for (const m of records.maintenance ?? []) push(m.due_date, { kind: "chore", rec: m });
  for (const t of records.tasks ?? []) if (!t.done) push(t.due_date, { kind: "task", rec: t });
  return { items, shifts };
}

const COLORS: Record<string, string> = { day: "var(--blue)", swing: "var(--purple)", night: "var(--indigo)", off: "var(--green)", event: "var(--orange)", bill: "var(--red)", chore: "var(--teal)", task: "var(--yellow)" };

export function ScheduleWidget() {
  const { records, today } = useStore();
  const end = addDays(today, 6);
  const { items, shifts } = useMemo(() => index(records, today, today, end), [records, today, end]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  let shown = 0;
  return (
    <div>
      {days.map((d) => {
        const s = shifts.get(d);
        const its = (items.get(d) ?? []).filter((i) => i.kind === "event" || i.kind === "bill");
        if (!s && !its.length) return null;
        if (shown >= 5) return null;
        shown++;
        return (
          <div key={d}>
            <div className={`agenda-day ${d === today ? "today" : ""}`}>{d === today ? "Today" : friendlyDate(d, today)}</div>
            {s && (
              <div className="agenda-item">
                <span className="bar-v" style={{ background: COLORS[String(s.shift_type)] }} />
                <div>
                  <div className="t">{s.shift_type === "off" ? "Off" : `${cap(String(s.shift_type))} Shift`}</div>
                  {s.start_time ? <div className="s">{fmtTime(s.start_time)}{s.end_time ? ` – ${fmtTime(s.end_time)}` : ""}</div> : null}
                </div>
              </div>
            )}
            {its.slice(0, 3).map((i) => (
              <div className="agenda-item" key={i.rec.id}>
                <span className="bar-v" style={{ background: COLORS[i.kind] }} />
                <div>
                  <div className="t">{i.rec.title}</div>
                  <div className="s">{i.kind === "bill" ? "Bill due" : fmtTime(i.rec.time) || cap(String(i.rec.kind ?? "event"))}</div>
                </div>
              </div>
            ))}
          </div>
        );
      })}
      {shown === 0 && <div className="empty-row">Nothing scheduled this week</div>}
    </div>
  );
}

export function SchedulePage() {
  const store = useStore();
  const { records, today } = store;
  const [view, setView] = useState<"month" | "week">("month");
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);

  const start = view === "month" ? startOfWeek(startOfMonth(cursor)) : startOfWeek(cursor);
  const weeks = view === "month" ? 6 : 1;
  const end = addDays(start, weeks * 7 - 1);
  const { items, shifts } = useMemo(() => index(records, today, start, end), [records, today, start, end]);
  const selIndex = useMemo(() => index(records, today, selected, selected), [records, today, selected]);
  const month = parseISO(cursor).getUTCMonth();
  const title = parseISO(view === "month" ? cursor : start).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const move = (n: number) => setCursor(view === "month" ? addMonths(startOfMonth(cursor), n) : addDays(cursor, 7 * n));

  const selShift = selIndex.shifts.get(selected);
  const selItems = selIndex.items.get(selected) ?? [];
  const selEvents = selItems.filter((i) => i.kind === "event").map((i) => i.rec);
  const selOther = selItems.filter((i) => i.kind !== "event").map((i) => i.rec);

  const setShift = async (type: string) => {
    if (selShift?.shift_type === type) return;
    const title = type === "off" ? "Off" : `${cap(type)} shift`;
    if (selShift) await store.update("shifts", selShift.id, { shift_type: type, title });
    else await store.create("shifts", { due_date: selected, shift_type: type, title });
  };
  const repeatWeeks = async (n: number) => {
    if (!selShift) return;
    for (let w = 1; w < n; w++) {
      const d = addDays(selected, w * 7);
      const ex = (records.shifts ?? []).find((s) => s.due_date === d);
      const f = { shift_type: selShift.shift_type, title: selShift.title, start_time: selShift.start_time ?? null, end_time: selShift.end_time ?? null };
      if (ex) await store.update("shifts", ex.id, f);
      else await store.create("shifts", { ...f, due_date: d });
    }
    store.notify(`Repeated for ${n - 1} more weeks`);
  };

  return (
    <>
      <PageHead title="Schedule" collections={["shifts", "events"]} actions={<button className="circle-btn" aria-label="New event" onClick={() => store.newRecord("events", { due_date: selected })}><Icon name="plus" size={18} stroke={2.4} /></button>} />
      <div className="cal-bar">
        <div className="month">{title}</div>
        <button className="circle-btn plain" aria-label="Previous" onClick={() => move(-1)}><Icon name="chevL" size={16} stroke={2.4} /></button>
        <button className="circle-btn plain" aria-label="Next" onClick={() => move(1)}><Icon name="chevR" size={16} stroke={2.4} /></button>
        <button className="text-btn" style={{ fontSize: 15, marginLeft: 4 }} onClick={() => { setCursor(today); setSelected(today); }}>Today</button>
        <div className="spacer" />
        <Segmented id="calview" value={view} onChange={setView} options={[{ value: "month", label: "Month" }, { value: "week", label: "Week" }]} />
      </div>
      <div className="cal-dow">{["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
      {Array.from({ length: weeks }, (_, w) => (
        <div className="cal-week" key={w}>
          {Array.from({ length: 7 }, (_, i) => {
            const d = addDays(start, w * 7 + i);
            const s = shifts.get(d);
            const kinds = [...new Set((items.get(d) ?? []).map((x) => x.kind))];
            const cls = [d === today && "today", d === selected && "selected", view === "month" && parseISO(d).getUTCMonth() !== month && "other", (i === 0 || i === 6) && "weekend"].filter(Boolean).join(" ");
            return (
              <motion.button key={d} className={`cal-day ${cls}`} onClick={() => setSelected(d)} whileTap={{ scale: 0.94 }} transition={spring} aria-label={friendlyDate(d, today)}>
                <span className="n">{parseISO(d).getUTCDate()}</span>
                <span className={`shift k-${s?.shift_type ?? ""}`}>{s ? (s.shift_type === "off" ? "Off" : cap(String(s.shift_type))) : ""}</span>
                <span className="dots">{kinds.slice(0, 4).map((k) => <i key={k} className={`bg-${k}`} />)}</span>
              </motion.button>
            );
          })}
        </div>
      ))}
      <div className="legend">
        <span><i className="bg-event" />Events</span>
        <span><i className="bg-bill" />Bills</span>
        <span><i className="bg-chore" />Chores & car</span>
        <span><i className="bg-task" />Tasks</span>
      </div>

      <div className="two-col">
        <div>
          <Section title={parseISO(selected).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })} foot={selShift ? <span>Repeat weekly: {[4, 8, 12].map((n) => <button key={n} className="text-btn" style={{ fontSize: 13, marginLeft: 8 }} onClick={() => repeatWeeks(n)}>{n} weeks</button>)}</span> : "Pick a shift type for this day."}>
            <div className="field-row">
              <span className="label">Shift</span>
              <span className="ctrl">
                <Segmented id="shift" value={(selShift?.shift_type as string) ?? ""} onChange={setShift} options={[{ value: "day", label: "Day" }, { value: "swing", label: "Swing" }, { value: "night", label: "Night" }, { value: "off", label: "Off" }]} />
              </span>
            </div>
            {selShift && (
              <div className="rows">
                <ItemRow item={selShift} noCheck sub={selShift.start_time ? `${fmtTime(selShift.start_time)} – ${fmtTime(selShift.end_time)}` : "Add times"} right={<span className="chevron"><Icon name="chevR" size={15} stroke={2.4} /></span>} />
              </div>
            )}
          </Section>
          {selOther.length > 0 && (
            <Section title="Also Due">
              <List items={selOther} render={(r) => <ItemRow item={r} checked={false} sub={r.collection.replace("_", " ")} />} />
            </Section>
          )}
        </div>
        <div>
          <Section title="Events" count={selEvents.length}>
            <List items={selEvents} empty="No events" render={(e) => <ItemRow item={e} sub={<Sub parts={[fmtTime(e.time), e.location as string, cap(String(e.kind ?? ""))]} />} />} />
            <button className="action-row" onClick={() => store.newRecord("events", { due_date: selected })}>Add Event</button>
          </Section>
          <Section title="Upcoming" foot="Reminders appear 2 days and 1 day before each event.">
            <List
              items={(records.events ?? []).filter((e) => !e.done && e.due_date && e.due_date >= today)}
              limit={8}
              empty="Nothing scheduled"
              render={(e) => <ItemRow item={e} sub={<Sub parts={[<Due date={e.due_date} today={today} />, fmtTime(e.time)]} />} />}
            />
          </Section>
        </div>
      </div>
    </>
  );
}
