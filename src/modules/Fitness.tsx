import { useState } from "react";
import { useStore } from "../store.tsx";
import { AddForm, ItemRow, List, Progress, SectionLabel, Stat } from "../components/ui.tsx";
import { LineChart } from "../components/LineChart.tsx";
import { fmtRun, goalProgress, latestMetric, toNum } from "../../shared/logic.ts";
import { addDays, friendlyDate } from "../../shared/dates.ts";

const fmtMetric = (metric: string, v: number | null) => (v === null ? "—" : metric === "run_time" ? fmtRun(v) : metric === "body_fat" ? `${v}%` : String(v));

export function FitnessModule({ expanded }: { expanded: boolean }) {
  const store = useStore();
  const { records, today } = store;
  const [w, setW] = useState("");
  const [bf, setBf] = useState("");
  const [range, setRange] = useState(90);
  const weighIns = [...(records.weigh_ins ?? [])].filter((x) => x.weight && x.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  const from = addDays(today, -range);
  const pts = weighIns.filter((x) => x.due_date! >= from).map((x) => ({ x: x.due_date!, y: toNum(x.weight) }));
  const latest = latestMetric(records, "weight");
  const latestBf = latestMetric(records, "body_fat");
  const old = weighIns.filter((x) => x.due_date! <= addDays(today, -30)).pop();
  const change = latest.value !== null && old ? Math.round((latest.value - toNum(old.weight)) * 10) / 10 : null;
  const goals = (records.fitness_goals ?? []).filter((g) => !g.done);
  const weightGoal = goals.find((g) => g.metric === "weight");
  const tests = [...(records.fitness_tests ?? [])].reverse();
  const lastTest = tests[0];

  const logWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!w) return;
    await store.create("weigh_ins", { due_date: today, weight: Number(w), body_fat: bf ? Number(bf) : null }).catch(() => {});
    store.notify(`Logged ${w} lb`);
    setW("");
    setBf("");
  };

  return (
    <div>
      <div className="stats">
        <Stat k="Weight" v={latest.value !== null ? `${latest.value}` : "—"} s={latest.date ? friendlyDate(latest.date, today) : "lb"} />
        <Stat k="30-day change" v={change === null ? "—" : `${change > 0 ? "+" : ""}${change}`} tone={change === null ? undefined : change <= 0 ? "pos" : "neg"} s="lb" />
        <Stat k="Body fat" v={fmtMetric("body_fat", latestBf.value)} s={latestBf.date ? friendlyDate(latestBf.date, today) : ""} />
        {expanded && lastTest && <Stat k="Last test" v={`${lastTest.pushups ?? "—"}/${lastTest.situps ?? "—"}`} s={`push/sit · run ${lastTest.run_time ?? "—"}`} />}
      </div>
      <div className="row-flex" style={{ justifyContent: "flex-end", margin: "4px 0" }}>
        {expanded &&
          [30, 90, 365].map((n) => (
            <button key={n} className={`btn sm ${range === n ? "primary" : "ghost"}`} onClick={() => setRange(n)}>
              {n === 365 ? "1y" : `${n}d`}
            </button>
          ))}
      </div>
      <LineChart points={pts} goal={weightGoal ? toNum(weightGoal.target) : null} height={expanded ? 220 : 140} unit=" lb" />
      <form className="quick-add" onSubmit={logWeight}>
        <span className="plus">+</span>
        <input inputMode="decimal" placeholder="Today's weight (lb)" value={w} onChange={(e) => setW(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Weight" />
        <input inputMode="decimal" placeholder="BF %" value={bf} onChange={(e) => setBf(e.target.value.replace(/[^\d.]/g, ""))} style={{ maxWidth: 70 }} aria-label="Body fat percent" />
      </form>

      <SectionLabel count={goals.length}>Goals vs current</SectionLabel>
      {goals.length === 0 && <div className="empty">Set a target for weight, body fat, push-ups, sit-ups or run time.</div>}
      {goals.map((g) => {
        const { current, pct } = goalProgress(records, g);
        const metric = String(g.metric);
        return (
          <div key={g.id} style={{ padding: "6px 8px" }}>
            <ItemRow item={g} sub={`${metric.replace("_", " ")}: ${fmtMetric(metric, current)} → ${g.target}${g.due_date ? ` by ${friendlyDate(g.due_date, today)}` : ""}`} right={pct !== null ? <span className="chip blue">{pct}%</span> : null} />
            {pct !== null && <div style={{ padding: "0 8px 4px 43px" }}><Progress pct={pct} /></div>}
          </div>
        );
      })}
      {expanded && <AddForm collection="fitness_goals" label="New fitness goal" />}

      {expanded && (
        <div className="two-col">
          <div>
            <SectionLabel count={tests.length}>Test log</SectionLabel>
            <List items={tests.slice(0, 30)} empty="No tests logged." render={(t) => <ItemRow item={t} sub={[t.due_date, t.run_time ? `run ${t.run_time}${t.run_distance ? ` (${t.run_distance} mi)` : ""}` : null, t.pushups != null ? `${t.pushups} push-ups` : null, t.situps != null ? `${t.situps} sit-ups` : null].filter(Boolean).join(" · ")} />} />
            <AddForm collection="fitness_tests" initial={{ due_date: today }} label="Log a test" />
          </div>
          <div>
            <SectionLabel count={weighIns.length}>Weigh-ins</SectionLabel>
            <List items={[...weighIns].reverse().slice(0, 30)} empty="No weigh-ins." render={(x) => <ItemRow item={x} sub={[x.due_date, x.body_fat ? `${x.body_fat}% BF` : null].filter(Boolean).join(" · ")} />} />
          </div>
        </div>
      )}
    </div>
  );
}
