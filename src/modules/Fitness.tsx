import { useState } from "react";
import { useStore } from "../store.tsx";
import { Bar, ItemRow, List, Metric, PageHead, Section, Segmented, Sub } from "../components/ui.tsx";
import { Icon } from "../components/Icons.tsx";
import { LineChart } from "../components/LineChart.tsx";
import { fmtRun, goalProgress, latestMetric, toNum } from "../../shared/logic.ts";
import { addDays, friendlyDate } from "../../shared/dates.ts";
import type { RecordItem } from "../../shared/schema.ts";

const LABEL: Record<string, string> = { weight: "Weight", body_fat: "Body Fat", pushups: "Push-ups", situps: "Sit-ups", run_time: "Run" };
const fmtMetric = (metric: string, v: number | null) => (v === null ? "—" : metric === "run_time" ? fmtRun(v) : metric === "body_fat" ? `${v}%` : String(v));

function useFitness(range = 90) {
  const { records, today } = useStore();
  const weighIns = [...(records.weigh_ins ?? [])].filter((x) => x.weight && x.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  const from = addDays(today, -range);
  const pts = weighIns.filter((x) => x.due_date! >= from).map((x) => ({ x: x.due_date!, y: toNum(x.weight) }));
  const latest = latestMetric(records, "weight");
  const bf = latestMetric(records, "body_fat");
  const old = weighIns.filter((x) => x.due_date! <= addDays(today, -30)).pop();
  const change = latest.value !== null && old ? Math.round((latest.value - toNum(old.weight)) * 10) / 10 : null;
  const goals = (records.fitness_goals ?? []).filter((g) => !g.done);
  const weightGoal = goals.find((g) => g.metric === "weight");
  return { records, today, weighIns, pts, latest, bf, change, goals, weightGoal };
}

function GoalRow({ g, records, today }: { g: RecordItem; records: Record<string, RecordItem[]>; today: string }) {
  const { current, pct } = goalProgress(records, g);
  const metric = String(g.metric);
  return (
    <ItemRow
      item={g}
      sub={
        <>
          <Sub parts={[`${LABEL[metric] ?? metric} ${fmtMetric(metric, current)} of ${g.target}`, g.due_date ? `by ${friendlyDate(g.due_date, today)}` : null]} />
          {pct !== null && <Bar pct={pct} color="var(--pink)" />}
        </>
      }
      right={pct !== null ? <span className="value">{pct}%</span> : null}
    />
  );
}

export function FitnessWidget() {
  const f = useFitness(60);
  return (
    <>
      <div className="metrics">
        <Metric k="Weight" v={f.latest.value ?? "—"} unit={f.latest.value !== null ? "lb" : undefined} s={f.change !== null ? `${f.change > 0 ? "+" : ""}${f.change} lb in 30 days` : f.latest.date ? friendlyDate(f.latest.date, f.today) : ""} />
        <Metric k="Body Fat" v={fmtMetric("body_fat", f.bf.value)} s={f.bf.date ? friendlyDate(f.bf.date, f.today) : ""} />
      </div>
      <div className="chart-wrap">
        <LineChart points={f.pts} goal={f.weightGoal ? toNum(f.weightGoal.target) : null} height={90} mini />
      </div>
      {f.goals.length > 0 && (
        <Section title="Goals">
          <List items={f.goals} limit={2} render={(g) => <GoalRow g={g} records={f.records} today={f.today} />} />
        </Section>
      )}
    </>
  );
}

function WeighInRow() {
  const store = useStore();
  const [w, setW] = useState("");
  const [bf, setBf] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!w) return;
    await store.create("weigh_ins", { due_date: store.today, weight: Number(w), body_fat: bf ? Number(bf) : null }).catch(() => {});
    store.notify(`Logged ${w} lb`);
    setW("");
    setBf("");
  };
  return (
    <form className="field-row" onSubmit={save}>
      <span className="label">Log today</span>
      <span className="ctrl" style={{ gap: 8 }}>
        <input className="row-input" inputMode="decimal" placeholder="Weight" value={w} onChange={(e) => setW(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Weight in pounds" />
        <input className="row-input" inputMode="decimal" placeholder="Body fat %" value={bf} onChange={(e) => setBf(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Body fat percent" style={{ maxWidth: 96 }} />
      </span>
      {w && <button className="text-btn bold" style={{ fontSize: 15 }}>Save</button>}
    </form>
  );
}

export function FitnessPage() {
  const store = useStore();
  const [range, setRange] = useState<"30" | "90" | "365">("90");
  const f = useFitness(Number(range));
  const tests = [...(f.records.fitness_tests ?? [])].reverse();
  const last = tests[0];
  return (
    <>
      <PageHead title="Fitness" collections={["weigh_ins", "fitness_tests", "fitness_goals"]} actions={<button className="circle-btn" aria-label="Log a test" onClick={() => store.newRecord("fitness_tests", { due_date: f.today })}><Icon name="plus" size={18} stroke={2.4} /></button>} />
      <div className="metrics">
        <Metric k="Weight" v={f.latest.value ?? "—"} unit={f.latest.value !== null ? "lb" : undefined} s={f.latest.date ? friendlyDate(f.latest.date, f.today) : ""} />
        <Metric k="30-Day Change" v={f.change === null ? "—" : `${f.change > 0 ? "+" : ""}${f.change}`} unit={f.change === null ? undefined : "lb"} />
        <Metric k="Body Fat" v={fmtMetric("body_fat", f.bf.value)} s={f.bf.date ? friendlyDate(f.bf.date, f.today) : ""} />
        <Metric k="Last Test" v={last ? `${last.pushups ?? "—"} / ${last.situps ?? "—"}` : "—"} s={last ? `Push / sit${last.run_time ? ` · run ${last.run_time}` : ""}` : ""} />
      </div>
      <Section title="Weight" action={<Segmented id="range" value={range} onChange={setRange} options={[{ value: "30", label: "M" }, { value: "90", label: "3M" }, { value: "365", label: "Y" }]} />}>
        <div className="chart-pad">
          <LineChart points={f.pts} goal={f.weightGoal ? toNum(f.weightGoal.target) : null} height={200} />
        </div>
        <WeighInRow />
      </Section>
      <div className="two-col">
        <div>
          <Section title="Goals" count={f.goals.length}>
            <List items={f.goals} empty="Set a target for weight, body fat, push-ups, sit-ups or run time" render={(g) => <GoalRow g={g} records={f.records} today={f.today} />} />
            <button className="action-row" onClick={() => store.newRecord("fitness_goals")}>Add Goal</button>
          </Section>
          <Section title="Weigh-ins" count={f.weighIns.length}>
            <List items={[...f.weighIns].reverse()} limit={10} empty="No weigh-ins" render={(x) => <ItemRow item={x} sub={x.body_fat ? `${x.body_fat}% body fat` : undefined} right={<span className="value">{friendlyDate(x.due_date, f.today)}</span>} />} />
          </Section>
        </div>
        <div>
          <Section title="Test Log" count={tests.length}>
            <List
              items={tests}
              limit={12}
              empty="No tests logged"
              render={(t) => <ItemRow item={t} sub={<Sub parts={[t.run_time ? `Run ${t.run_time}${t.run_distance ? ` (${t.run_distance} mi)` : ""}` : null, t.pushups != null ? `${t.pushups} push-ups` : null, t.situps != null ? `${t.situps} sit-ups` : null]} />} right={<span className="value">{friendlyDate(t.due_date, f.today)}</span>} />}
            />
            <button className="action-row" onClick={() => store.newRecord("fitness_tests", { due_date: f.today })}>Log Test</button>
          </Section>
        </div>
      </div>
    </>
  );
}
