import { useStore } from "../store.tsx";
import { AddForm, DueChip, ItemRow, List, QuickAdd, SectionLabel } from "../components/ui.tsx";
import { billsDue, doneToday, money, remindersFor, shiftOn, WORK_SHIFTS } from "../../shared/logic.ts";
import { addDays, friendlyDate } from "../../shared/dates.ts";

export function ShiftCard() {
  const { records, today } = useStore();
  const s = shiftOn(records, today);
  const working = s && WORK_SHIFTS.has(String(s.shift_type));
  const next = (records.shifts ?? []).find((x) => x.due_date && x.due_date > today && WORK_SHIFTS.has(String(x.shift_type)));
  return (
    <div className={`shift-card ${working ? "" : "off"}`}>
      <div style={{ flex: 1 }}>
        <div className="small">Today's shift</div>
        <div className="big">{working ? `${String(s!.shift_type).replace(/^./, (c) => c.toUpperCase())} shift` : "Off day"}</div>
        {working && (s!.start_time || s!.location) ? (
          <div className="small">
            {[s!.start_time && `${s!.start_time}${s!.end_time ? `–${s!.end_time}` : ""}`, s!.location].filter(Boolean).join(" · ")}
          </div>
        ) : null}
      </div>
      {next && (
        <div style={{ textAlign: "right" }}>
          <div className="small">Next</div>
          <div style={{ fontWeight: 600 }}>
            {friendlyDate(next.due_date, today)} · {String(next.shift_type)}
          </div>
        </div>
      )}
    </div>
  );
}

export function TodayModule({ expanded }: { expanded: boolean }) {
  const { records, today } = useStore();
  const priorities = (records.priorities ?? [])
    .filter((p) => (!p.done && (!p.due_date || p.due_date <= today)) || (p.done && p.last_done === today))
    .sort((a, b) => Number(a.done) - Number(b.done) || Number(a.rank || 99) - Number(b.rank || 99));
  const shown = expanded ? priorities : priorities.slice(0, 3);
  const upcomingPriorities = (records.priorities ?? []).filter((p) => !p.done && p.due_date && p.due_date > today);
  const checklist = (records.checklist ?? []).filter((c) => !c.due_date || c.due_date <= addDays(today, 0) || doneToday(c, today));
  const bills = billsDue(records, today, 7);
  const decisions = (records.decisions ?? []).filter((d) => !d.done);
  const reminders = remindersFor(records, today);

  return (
    <div className={expanded ? "two-col" : undefined}>
      <div>
        <ShiftCard />
        <SectionLabel count={priorities.filter((p) => !p.done).length}>Top priorities</SectionLabel>
        <List
          items={shown}
          empty="Pick up to three things that matter today."
          render={(p) => <ItemRow item={p} right={p.due_date && p.due_date < today ? <DueChip date={p.due_date} today={today} /> : null} />}
        />
        {priorities.filter((p) => !p.done).length < 3 || expanded ? <QuickAdd collection="priorities" placeholder="Add a priority…" withDate={expanded} /> : null}
        {expanded && upcomingPriorities.length > 0 && (
          <>
            <SectionLabel>Later</SectionLabel>
            <List items={upcomingPriorities} empty="" render={(p) => <ItemRow item={p} right={<DueChip date={p.due_date} today={today} />} />} />
          </>
        )}

        {reminders.length > 0 && (
          <>
            <SectionLabel>Heads up</SectionLabel>
            <List
              items={reminders.map((r) => r.event)}
              empty=""
              render={(e) => <ItemRow item={e} sub={[e.time, e.location].filter(Boolean).join(" · ") || undefined} right={<DueChip date={e.due_date} today={today} />} />}
            />
          </>
        )}

        <SectionLabel count={bills.length}>Bills due in 7 days</SectionLabel>
        <List
          items={bills}
          empty="Nothing due this week."
          render={(b) => (
            <ItemRow
              item={b}
              sub={b.autopay ? "Autopay" : undefined}
              right={
                <>
                  <span className="amount">{money(b.collection === "debts" ? b.min_payment : b.amount)}</span>
                  <DueChip date={b.due_date} today={today} />
                </>
              }
            />
          )}
        />
      </div>
      <div>
        <SectionLabel count={checklist.filter((c) => !doneToday(c, today)).length}>Daily checklist</SectionLabel>
        <List
          items={checklist}
          empty="Add habits you want to tick off every day."
          render={(c) => <ItemRow item={c} checked={doneToday(c, today)} sub={c.time_of_day && c.time_of_day !== "anytime" ? String(c.time_of_day) : undefined} />}
        />
        <QuickAdd collection="checklist" placeholder="Add daily item…" withDate={false} />

        <SectionLabel count={decisions.length}>Open decisions</SectionLabel>
        <List items={decisions} empty="No open decisions." render={(d) => <ItemRow item={d} sub={d.options ? String(d.options) : undefined} right={<DueChip date={d.due_date} today={today} label="by" />} />} />
        {expanded ? <AddForm collection="decisions" /> : <QuickAdd collection="decisions" placeholder="Add a decision…" withDate={false} />}
      </div>
    </div>
  );
}
