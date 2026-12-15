import { useState } from "react";
import { useStore } from "../store.tsx";
import { AddRow, Bar, Due, ItemRow, List, PageHead, Section, Segmented, Sub } from "../components/ui.tsx";
import { Icon } from "../components/Icons.tsx";
import { toNum } from "../../shared/logic.ts";
import type { RecordItem } from "../../shared/schema.ts";

const PRI = { high: 0, normal: 1, low: 2 } as Record<string, number>;

function useGoals() {
  const { records, today } = useStore();
  const goals = (records.goals ?? []).filter((g) => !g.done);
  const pct = (g: RecordItem) => {
    const linked = (records.tasks ?? []).filter((t) => t.goal_id === g.id);
    return toNum(g.progress) || (linked.length ? Math.round((linked.filter((t) => t.done).length / linked.length) * 100) : 0);
  };
  const taskCount = (g: RecordItem) => {
    const linked = (records.tasks ?? []).filter((t) => t.goal_id === g.id);
    return linked.length ? `${linked.filter((t) => t.done).length} of ${linked.length} tasks` : null;
  };
  const open = (records.tasks ?? [])
    .filter((t) => !t.done || t.last_done === today)
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || (PRI[String(a.priority)] ?? 1) - (PRI[String(b.priority)] ?? 1));
  const completed = (records.tasks ?? []).filter((t) => t.done && t.last_done !== today).reverse();
  const goalName = (id: unknown) => records.goals?.find((g) => g.id === id)?.title;
  return { records, today, goals, pct, taskCount, open, completed, goalName };
}

function GoalRow({ g, pct, tasks, today }: { g: RecordItem; pct: number; tasks: string | null; today: string }) {
  return (
    <ItemRow
      item={g}
      sub={
        <>
          <Sub parts={[g.category as string, tasks, g.due_date ? <Due date={g.due_date} today={today} prefix="Due" /> : null]} />
          <Bar pct={pct} color="var(--orange)" />
        </>
      }
      right={<span className="value">{pct}%</span>}
    />
  );
}

function TaskRow({ t, today, goal }: { t: RecordItem; today: string; goal?: string }) {
  return <ItemRow item={t} sub={<Sub parts={[t.priority === "high" ? <span className="overdue">High priority</span> : null, !t.done && t.due_date ? <Due date={t.due_date} today={today} /> : null, goal]} />} />;
}

export function GoalsWidget() {
  const g = useGoals();
  return (
    <>
      <Section title="Goals">
        <List items={g.goals} limit={3} empty="What are you working toward?" render={(x) => <GoalRow g={x} pct={g.pct(x)} tasks={g.taskCount(x)} today={g.today} />} />
      </Section>
      <Section title="Tasks" count={g.open.filter((t) => !t.done).length}>
        <List items={g.open} limit={5} render={(t) => <TaskRow t={t} today={g.today} goal={g.goalName(t.goal_id)} />} />
        <AddRow collection="tasks" placeholder="New task" />
      </Section>
    </>
  );
}

export function GoalsPage() {
  const store = useStore();
  const g = useGoals();
  const [view, setView] = useState<"open" | "done">("open");
  return (
    <>
      <PageHead title="Goals & Tasks" collections={["goals", "tasks"]} actions={<button className="circle-btn" aria-label="New goal" onClick={() => store.newRecord("goals")}><Icon name="plus" size={18} stroke={2.4} /></button>} />
      <div className="two-col">
        <div>
          <Section title="Goals" count={g.goals.length}>
            <List items={g.goals} empty="What are you working toward?" render={(x) => <GoalRow g={x} pct={g.pct(x)} tasks={g.taskCount(x)} today={g.today} />} />
            <AddRow collection="goals" placeholder="New goal" />
          </Section>
        </div>
        <div>
          <Section title="Tasks" action={<Segmented id="tasks" value={view} onChange={setView} options={[{ value: "open", label: "Open" }, { value: "done", label: "Completed" }]} />}>
            {view === "open" ? (
              <>
                <List items={g.open} empty="All caught up" render={(t) => <TaskRow t={t} today={g.today} goal={g.goalName(t.goal_id)} />} />
                <AddRow collection="tasks" placeholder="New task (add a date: “call bank fri”)" />
              </>
            ) : (
              <List items={g.completed} limit={40} empty="Nothing completed yet" render={(t) => <TaskRow t={t} today={g.today} goal={g.goalName(t.goal_id)} />} />
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
