import { useStore } from "../store.tsx";
import { AddForm, ItemRow, List, QuickAdd, SectionLabel, Segmented } from "../components/ui.tsx";
import { choreScheduledDate, doneToday, isOffDay } from "../../shared/logic.ts";
import { diffDays, friendlyDate } from "../../shared/dates.ts";
import { useState } from "react";

export function CleaningModule({ expanded }: { expanded: boolean }) {
  const { records, today } = useStore();
  const [freq, setFreq] = useState("all");
  const chores = (records.chores ?? []).filter((c) => !c.done);
  const withDate = chores
    .map((c) => ({ c, when: choreScheduledDate(records, c, today) }))
    .sort((a, b) => (a.when ?? "9999").localeCompare(b.when ?? "9999"));
  const todayList = withDate.filter((x) => x.when === today || doneToday(x.c, today));
  const upcoming = withDate.filter((x) => x.when !== today && !doneToday(x.c, today));
  const filtered = freq === "all" ? upcoming : upcoming.filter((x) => x.c.recurrence === freq);
  const offToday = isOffDay(records, today);

  const chip = (c: (typeof withDate)[number]) => {
    const overdue = c.c.due_date && c.c.due_date < today;
    return (
      <>
        {overdue && <span className="chip red">{-diffDays(c.c.due_date!, today)}d late</span>}
        <span className="chip">{c.when ? friendlyDate(c.when, today) : "—"}</span>
      </>
    );
  };

  return (
    <div>
      <SectionLabel count={todayList.filter((x) => !doneToday(x.c, today)).length}>
        Today {offToday ? "· off day" : "· work day"}
      </SectionLabel>
      <List
        items={todayList.map((x) => x.c)}
        empty={offToday ? "Nothing scheduled — enjoy it." : "Work day: chores move to your next off day."}
        render={(c) => <ItemRow item={c} checked={doneToday(c, today)} sub={[c.room, c.recurrence, c.minutes ? `${c.minutes} min` : null].filter(Boolean).join(" · ")} />}
      />
      <div className="section-label" style={{ justifyContent: "space-between" }}>
        <span>Coming up</span>
        {expanded && (
          <Segmented id="freq" value={freq} onChange={setFreq} options={[{ value: "all", label: "All" }, { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }, { value: "quarterly", label: "Quarterly" }]} />
        )}
      </div>
      <List
        items={(expanded ? filtered : filtered.slice(0, 5)).map((x) => x.c)}
        empty="No upcoming chores."
        render={(c) => <ItemRow item={c} checked={false} sub={[c.room, c.recurrence, c.last_done ? `last ${friendlyDate(c.last_done, today)}` : null].filter(Boolean).join(" · ")} right={chip(withDate.find((x) => x.c.id === c.id)!)} />}
      />
      {expanded ? <AddForm collection="chores" initial={{ due_date: today }} /> : <QuickAdd collection="chores" placeholder="Add weekly chore…" withDate={false} />}
    </div>
  );
}
