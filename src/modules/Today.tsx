import { useStore } from "../store.tsx";
import { AddRow, Due, ItemRow, List, Metric, PageHead, Section, Sub, fmtTime } from "../components/ui.tsx";
import { billsDue, doneToday, money, remindersFor, shiftOn, WORK_SHIFTS } from "../../shared/logic.ts";
import { friendlyDate } from "../../shared/dates.ts";
import type { RecordItem } from "../../shared/schema.ts";

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

function useToday() {
  const { records, today } = useStore();
  const s = shiftOn(records, today);
  const working = !!s && WORK_SHIFTS.has(String(s.shift_type));
  const next = (records.shifts ?? []).find((x) => x.due_date && x.due_date > today && WORK_SHIFTS.has(String(x.shift_type)));
  const priorities = (records.priorities ?? [])
    .filter((p) => (!p.done && (!p.due_date || p.due_date <= today)) || (p.done && p.last_done === today))
    .sort((a, b) => Number(a.done) - Number(b.done) || Number(a.rank || 99) - Number(b.rank || 99));
  const later = (records.priorities ?? []).filter((p) => !p.done && p.due_date && p.due_date > today);
  const checklist = (records.checklist ?? []).filter((c) => !c.due_date || c.due_date <= today || doneToday(c, today));
  const bills = billsDue(records, today, 7);
  const decisions = (records.decisions ?? []).filter((d) => !d.done);
  const reminders = remindersFor(records, today).map((r) => r.event);
  return { records, today, shift: s, working, next, priorities, later, checklist, bills, decisions, reminders };
}

const shiftText = (s: RecordItem | undefined, working: boolean) => (working ? `${cap(String(s!.shift_type))} Shift` : "Day Off");
const shiftTime = (s: RecordItem | undefined) => (s?.start_time ? `${fmtTime(s.start_time)}${s.end_time ? ` – ${fmtTime(s.end_time)}` : ""}` : "");
const billAmount = (b: RecordItem) => money(b.collection === "debts" ? b.min_payment : b.amount);

export function TodayWidget() {
  const t = useToday();
  return (
    <>
      <div className="hero">
        <div>
          <div className="big">{shiftText(t.shift, t.working)}</div>
          <div className="cap">{t.working ? [shiftTime(t.shift), t.shift?.location].filter(Boolean).join(" · ") || "Today" : "No work scheduled"}</div>
        </div>
        {t.next && (
          <div className="right">
            <div className="cap">Next shift</div>
            <div className="v">
              {friendlyDate(t.next.due_date, t.today)} · {cap(String(t.next.shift_type))}
            </div>
          </div>
        )}
      </div>
      <div className="two-col">
        <div>
          <Section title="Top 3" count={t.priorities.filter((p) => !p.done).length}>
            <List items={t.priorities} limit={3} render={(p) => <ItemRow item={p} />} />
            {t.priorities.filter((p) => !p.done).length < 3 && <AddRow collection="priorities" placeholder="Add a priority" />}
          </Section>
          <Section title="Due this week">
            <List items={t.bills} limit={4} empty="Nothing due" render={(b) => <ItemRow item={b} sub={<Due date={b.due_date} today={t.today} />} right={<span className="value">{billAmount(b)}</span>} />} />
          </Section>
        </div>
        <div>
          <Section title="Checklist" count={t.checklist.filter((c) => !doneToday(c, t.today)).length}>
            <List items={t.checklist} empty="No daily items" render={(c) => <ItemRow item={c} checked={doneToday(c, t.today)} sub={c.time_of_day && c.time_of_day !== "anytime" ? cap(String(c.time_of_day)) : undefined} />} />
          </Section>
          {(t.decisions.length > 0 || t.reminders.length > 0) && (
            <Section title={t.reminders.length ? "Coming up" : "Decisions"}>
              <List items={[...t.reminders, ...t.decisions]} limit={3} render={(r) => <ItemRow item={r} sub={r.collection === "events" ? <Sub parts={[<Due date={r.due_date} today={t.today} />, fmtTime(r.time)]} /> : "Decision"} />} />
            </Section>
          )}
        </div>
      </div>
    </>
  );
}

export function TodayPage() {
  const t = useToday();
  const store = useStore();
  const dueTotal = t.bills.reduce((s, b) => s + Number((b.collection === "debts" ? b.min_payment : b.amount) || 0), 0);
  return (
    <>
      <PageHead
        eyebrow={new Date(t.today + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        title="Today"
        collections={["priorities", "checklist", "decisions", "shifts", "bills", "debts", "events"]}
      />
      <div className="metrics">
        <Metric k="Shift" v={t.working ? cap(String(t.shift!.shift_type)) : "Off"} s={shiftTime(t.shift) || (t.working ? "" : "Enjoy the day")} />
        <Metric k="Next shift" v={t.next ? friendlyDate(t.next.due_date, t.today) : "—"} s={t.next ? `${cap(String(t.next.shift_type))}${t.next.start_time ? ` · ${fmtTime(t.next.start_time)}` : ""}` : "None scheduled"} />
        <Metric k="Due in 7 days" v={money(dueTotal)} s={`${t.bills.length} payment${t.bills.length === 1 ? "" : "s"}`} />
      </div>
      <div className="two-col">
        <div>
          <Section title="Top Priorities" count={t.priorities.filter((p) => !p.done).length} foot="Keep it to three. Add a date to plan one for later.">
            <List items={t.priorities} render={(p) => <ItemRow item={p} sub={p.due_date && p.due_date < t.today ? <Due date={p.due_date} today={t.today} /> : undefined} />} />
            <AddRow collection="priorities" placeholder="Add a priority" />
          </Section>
          {t.later.length > 0 && (
            <Section title="Later">
              <List items={t.later} render={(p) => <ItemRow item={p} sub={<Due date={p.due_date} today={t.today} />} />} />
            </Section>
          )}
          {t.reminders.length > 0 && (
            <Section title="Coming Up">
              <List items={t.reminders} render={(e) => <ItemRow item={e} sub={<Sub parts={[<Due date={e.due_date} today={t.today} />, fmtTime(e.time), e.location as string]} />} />} />
            </Section>
          )}
          <Section title="Bills Due in 7 Days" count={t.bills.length}>
            <List items={t.bills} empty="Nothing due this week" render={(b) => <ItemRow item={b} sub={<Sub parts={[<Due date={b.due_date} today={t.today} />, b.autopay ? "Autopay" : null]} />} right={<span className="value">{billAmount(b)}</span>} />} />
          </Section>
        </div>
        <div>
          <Section title="Daily Checklist" count={t.checklist.filter((c) => !doneToday(c, t.today)).length} foot="Resets every day.">
            <List items={t.checklist} render={(c) => <ItemRow item={c} checked={doneToday(c, t.today)} sub={c.time_of_day && c.time_of_day !== "anytime" ? cap(String(c.time_of_day)) : undefined} />} />
            <AddRow collection="checklist" placeholder="Add daily item" />
          </Section>
          <Section title="Open Decisions" count={t.decisions.length}>
            <List items={t.decisions} render={(d) => <ItemRow item={d} sub={<Sub parts={[d.options as string, d.due_date ? <Due date={d.due_date} today={t.today} prefix="Decide by" /> : null]} />} />} />
            <AddRow collection="decisions" placeholder="Add a decision" />
          </Section>
          <button className="btn" onClick={() => store.newRecord("events", { due_date: t.today })}>Add event</button>
        </div>
      </div>
    </>
  );
}
