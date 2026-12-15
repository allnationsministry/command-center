import { useStore } from "../store.tsx";
import { AddForm, DueChip, ItemRow, List, Progress, QuickAdd, SectionLabel } from "../components/ui.tsx";
import { toNum } from "../../shared/logic.ts";

const PRI = { high: 0, normal: 1, low: 2 } as Record<string, number>;

export function GoalsModule({ expanded }: { expanded: boolean }) {
  const store = useStore();
  const { records, today } = store;
  const goals = (records.goals ?? []).filter((g) => !g.done || expanded);
  const tasks = (records.tasks ?? [])
    .filter((t) => !t.done || t.last_done === today)
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || (PRI[String(a.priority)] ?? 1) - (PRI[String(b.priority)] ?? 1));
  const done = (records.tasks ?? []).filter((t) => t.done && t.last_done !== today).reverse();
  const goalName = (id: unknown) => records.goals?.find((g) => g.id === id)?.title;

  return (
    <div className={expanded ? "two-col" : undefined}>
      <div>
        <SectionLabel count={goals.filter((g) => !g.done).length}>Goals</SectionLabel>
        {goals.length === 0 && <div className="empty">What are you working toward?</div>}
        {(expanded ? goals : goals.slice(0, 4)).map((g) => {
          const linked = (records.tasks ?? []).filter((t) => t.goal_id === g.id);
          const pct = toNum(g.progress) || (linked.length ? Math.round((linked.filter((t) => t.done).length / linked.length) * 100) : 0);
          return (
            <div key={g.id}>
              <ItemRow item={g} sub={[g.category, linked.length ? `${linked.filter((t) => t.done).length}/${linked.length} tasks` : null].filter(Boolean).join(" · ") || undefined} right={<><span className="chip blue">{pct}%</span><DueChip date={g.due_date} today={today} /></>} />
              <div style={{ padding: "0 8px 8px 43px" }}><Progress pct={pct} /></div>
            </div>
          );
        })}
        {expanded ? <AddForm collection="goals" /> : <QuickAdd collection="goals" placeholder="Add goal…" />}
      </div>
      <div>
        <SectionLabel count={tasks.filter((t) => !t.done).length}>Tasks</SectionLabel>
        <List
          items={expanded ? tasks : tasks.slice(0, 6)}
          empty="No open tasks."
          render={(t) => (
            <ItemRow
              item={t}
              sub={[t.priority === "high" ? "‼︎ high" : null, goalName(t.goal_id)].filter(Boolean).join(" · ") || undefined}
              right={!t.done ? <DueChip date={t.due_date} today={today} /> : null}
            />
          )}
        />
        <QuickAdd collection="tasks" placeholder="Add task…" />
        {expanded && done.length > 0 && (
          <>
            <SectionLabel count={done.length}>Completed</SectionLabel>
            <List items={done.slice(0, 30)} empty="" render={(t) => <ItemRow item={t} />} />
          </>
        )}
      </div>
    </div>
  );
}
