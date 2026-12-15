import { useState } from "react";
import { useStore } from "../store.tsx";
import { AddRow, ItemRow, List, PageHead, Section, Segmented, Sub } from "../components/ui.tsx";
import { Icon } from "../components/Icons.tsx";
import { choreScheduledDate, doneToday, isOffDay } from "../../shared/logic.ts";
import { diffDays, friendlyDate } from "../../shared/dates.ts";
import type { RecordItem } from "../../shared/schema.ts";

const cap = (s: unknown) => String(s ?? "").replace(/^./, (c) => c.toUpperCase());

function useChores() {
  const { records, today } = useStore();
  const all = (records.chores ?? []).filter((c) => !c.done).map((c) => ({ c, when: choreScheduledDate(records, c, today) }));
  all.sort((a, b) => (a.when ?? "9999").localeCompare(b.when ?? "9999"));
  const todayList = all.filter((x) => x.when === today || doneToday(x.c, today)).map((x) => x.c);
  const upcoming = all.filter((x) => x.when !== today && !doneToday(x.c, today));
  return { today, offToday: isOffDay(records, today), todayList, upcoming };
}

function whenText(x: { c: RecordItem; when: string | null }, today: string) {
  const late = x.c.due_date && x.c.due_date < today ? -diffDays(x.c.due_date, today) : 0;
  return (
    <>
      {late > 0 && <span className="overdue">{late}d late · </span>}
      {x.when ? friendlyDate(x.when, today) : ""}
    </>
  );
}

export function CleaningWidget() {
  const c = useChores();
  return (
    <>
      <Section title={c.offToday ? "Today" : "Today · work day"}>
        <List items={c.todayList} empty={c.offToday ? "All clear" : "Chores move to your next day off"} render={(x) => <ItemRow item={x} checked={doneToday(x, c.today)} sub={x.room as string} />} />
      </Section>
      <Section title="Next up">
        <List items={c.upcoming.map((x) => x.c)} limit={3} empty="Nothing scheduled" render={(x) => <ItemRow item={x} checked={false} right={<span>{whenText(c.upcoming.find((u) => u.c.id === x.id)!, c.today)}</span>} />} />
      </Section>
    </>
  );
}

export function CleaningPage() {
  const store = useStore();
  const c = useChores();
  const [freq, setFreq] = useState("all");
  const list = freq === "all" ? c.upcoming : c.upcoming.filter((x) => x.c.recurrence === freq);
  return (
    <>
      <PageHead title="Cleaning" collections={["chores"]} actions={<button className="circle-btn" aria-label="New chore" onClick={() => store.newRecord("chores", { due_date: c.today })}><Icon name="plus" size={18} stroke={2.4} /></button>} />
      <Section title="Today" count={c.todayList.filter((x) => !doneToday(x, c.today)).length} foot={c.offToday ? "Day off: chores due now are scheduled for today." : "Work day: chores are moved to your next day off."}>
        <List items={c.todayList} empty="Nothing for today" render={(x) => <ItemRow item={x} checked={doneToday(x, c.today)} sub={<Sub parts={[x.room as string, cap(x.recurrence), x.minutes ? `${x.minutes} min` : null]} />} />} />
      </Section>
      <div style={{ marginBottom: 12 }}>
        <Segmented id="freq" full value={freq} onChange={setFreq} options={[{ value: "all", label: "All" }, { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }, { value: "quarterly", label: "Quarterly" }]} />
      </div>
      <Section title="Upcoming" count={list.length}>
        <List
          items={list.map((x) => x.c)}
          empty="No chores here"
          render={(x) => <ItemRow item={x} checked={false} sub={<Sub parts={[x.room as string, cap(x.recurrence), x.last_done ? `Last done ${friendlyDate(x.last_done, c.today)}` : null]} />} right={<span>{whenText(c.upcoming.find((u) => u.c.id === x.id)!, c.today)}</span>} />}
        />
        <AddRow collection="chores" placeholder="New weekly chore" />
      </Section>
    </>
  );
}
