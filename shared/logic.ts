// Derived views shared by the dashboard and the morning-brief endpoint.

import { addDays, diffDays, friendlyDate, type ISODate } from "./dates.ts";
import type { RecordItem } from "./schema.ts";

export type Records = Record<string, RecordItem[]>;

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};
export const toNum = num;

export const money = (v: unknown) =>
  num(v).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

const byDue = (a: RecordItem, b: RecordItem) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");

export const WORK_SHIFTS = new Set(["day", "swing", "night"]);

export function shiftOn(records: Records, date: ISODate): RecordItem | undefined {
  return (records.shifts ?? []).find((s) => s.due_date === date);
}

export function isOffDay(records: Records, date: ISODate): boolean {
  const s = shiftOn(records, date);
  return !s || !WORK_SHIFTS.has(String(s.shift_type));
}

/** True when a recurring item was completed today (used to show its checkbox as ticked). */
export function doneToday(r: RecordItem, today: ISODate): boolean {
  return r.last_done === today;
}

/** Chores get placed on the first off day on/after their due date (or today, if overdue). */
export function choreScheduledDate(records: Records, chore: RecordItem, today: ISODate): ISODate | null {
  if (!chore.due_date) return null;
  const start = chore.due_date < today ? today : chore.due_date;
  if (chore.off_days_only === false) return start;
  for (let i = 0; i < 21; i++) {
    const d = addDays(start, i);
    if (isOffDay(records, d)) return d;
  }
  return start;
}

export function choresFor(records: Records, date: ISODate, today: ISODate): RecordItem[] {
  return (records.chores ?? []).filter((c) => !c.done && choreScheduledDate(records, c, today) === date);
}

export function billsDue(records: Records, today: ISODate, days: number): RecordItem[] {
  const end = addDays(today, days);
  return [...(records.bills ?? []), ...(records.debts ?? [])]
    .filter((b) => !b.done && b.due_date && b.due_date <= end)
    .sort(byDue);
}

export function remindersFor(records: Records, today: ISODate): { event: RecordItem; daysAway: number }[] {
  const out: { event: RecordItem; daysAway: number }[] = [];
  for (const e of records.events ?? []) {
    if (e.done || !e.due_date) continue;
    const away = diffDays(e.due_date, today);
    const days = String(e.remind_days ?? "2,1")
      .split(",")
      .map((x) => parseInt(x.trim(), 10))
      .filter((n) => Number.isFinite(n));
    if (away === 0 || days.includes(away)) out.push({ event: e, daysAway: away });
  }
  return out.sort((a, b) => a.daysAway - b.daysAway);
}

export interface CashFlow {
  next_payday: ISODate | null;
  payday_amount: number;
  available: number;
  outflows: { title: string; amount: number; due_date: string | null; collection: string; id: string }[];
  total_out: number;
  projected: number;
}

export function cashFlow(records: Records, today: ISODate): CashFlow {
  const paydays = (records.income ?? []).filter((i) => !i.done && i.due_date && i.due_date >= today).sort(byDue);
  const next = paydays[0]?.due_date ?? null;
  const payday_amount = paydays.filter((p) => p.due_date === next).reduce((s, p) => s + num(p.amount), 0);
  const available = (records.accounts ?? [])
    .filter((a) => !a.done && ["checking", "cash"].includes(String(a.kind ?? "checking")))
    .reduce((s, a) => s + num(a.balance), 0);
  const horizon = next ?? addDays(today, 14);
  const outflows = [
    ...(records.bills ?? []).map((b) => ({ r: b, amount: num(b.amount) })),
    ...(records.debts ?? []).map((d) => ({ r: d, amount: num(d.min_payment) })),
  ]
    .filter(({ r }) => !r.done && r.due_date && r.due_date < horizon)
    .sort((a, b) => byDue(a.r, b.r))
    .map(({ r, amount }) => ({ title: r.title, amount, due_date: r.due_date, collection: r.collection, id: r.id }));
  const total_out = outflows.reduce((s, o) => s + o.amount, 0);
  return { next_payday: next, payday_amount, available, outflows, total_out, projected: available - total_out };
}

export function maintenanceDue(records: Records, today: ISODate, days = 30, miles = 500) {
  const vehicles = new Map((records.vehicles ?? []).map((v) => [v.id, v]));
  return (records.maintenance ?? [])
    .filter((m) => !m.done)
    .map((m) => {
      const v = vehicles.get(String(m.vehicle_id));
      const milesLeft = m.due_mileage && v?.mileage ? num(m.due_mileage) - num(v.mileage) : null;
      const daysLeft = m.due_date ? diffDays(m.due_date, today) : null;
      return { item: m, vehicle: v, milesLeft, daysLeft };
    })
    .filter((x) => (x.daysLeft !== null && x.daysLeft <= days) || (x.milesLeft !== null && x.milesLeft <= miles))
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));
}

export function runSeconds(v: unknown): number | null {
  const m = /^(\d+):(\d{1,2})$/.exec(String(v ?? "").trim());
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n * 60 : null;
}

export function latestMetric(records: Records, metric: string): { value: number | null; date: string | null } {
  if (metric === "weight" || metric === "body_fat") {
    const rows = (records.weigh_ins ?? [])
      .filter((w) => w[metric] !== undefined && w[metric] !== null && w[metric] !== "")
      .sort(byDue);
    const last = rows[rows.length - 1];
    return { value: last ? num(last[metric]) : null, date: last?.due_date ?? null };
  }
  const rows = (records.fitness_tests ?? []).filter((t) => t[metric] !== undefined && t[metric] !== null && t[metric] !== "").sort(byDue);
  const last = rows[rows.length - 1];
  if (!last) return { value: null, date: null };
  return { value: metric === "run_time" ? runSeconds(last.run_time) : num(last[metric]), date: last.due_date };
}

export function goalProgress(records: Records, goal: RecordItem): { current: number | null; pct: number | null } {
  const metric = String(goal.metric ?? "weight");
  const { value } = latestMetric(records, metric);
  const toVal = (v: unknown) => (metric === "run_time" ? runSeconds(v) : v === "" || v == null ? null : num(v));
  const target = toVal(goal.target);
  const start = toVal(goal.start_value);
  if (value === null || target === null) return { current: value, pct: null };
  if (start === null || start === target) return { current: value, pct: value === target ? 100 : null };
  const pct = Math.max(0, Math.min(100, ((start - value) / (start - target)) * 100));
  return { current: value, pct: Math.round(pct) };
}

export function fmtRun(sec: number | null): string {
  if (sec === null) return "—";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export interface Summary {
  date: ISODate;
  shift: { type: string; start?: unknown; end?: unknown; title: string } | null;
  priorities: RecordItem[];
  checklist_pending: RecordItem[];
  bills_due_7d: RecordItem[];
  overdue: RecordItem[];
  events_today: RecordItem[];
  reminders: { title: string; date: string | null; days_away: number }[];
  chores_today: RecordItem[];
  tasks_due: RecordItem[];
  decisions_open: RecordItem[];
  maintenance_due: { title: string; vehicle?: string; days_left: number | null; miles_left: number | null }[];
  cash_flow: CashFlow;
  weight: { latest: number | null; change_30d: number | null };
  brief: string;
}

export function buildSummary(records: Records, today: ISODate): Summary {
  const shift = shiftOn(records, today);
  const priorities = (records.priorities ?? [])
    .filter((p) => !p.done && (!p.due_date || p.due_date <= today))
    .sort((a, b) => num(a.rank || 99) - num(b.rank || 99))
    .slice(0, 3);
  const checklist_pending = (records.checklist ?? []).filter((c) => !c.done && !doneToday(c, today) && (!c.due_date || c.due_date <= today));
  const bills_due_7d = billsDue(records, today, 7);
  const overdue = [
    ...(records.bills ?? []),
    ...(records.debts ?? []),
    ...(records.tasks ?? []),
    ...(records.chores ?? []),
  ].filter((r) => !r.done && r.due_date && r.due_date < today);
  const events_today = (records.events ?? []).filter((e) => !e.done && e.due_date === today);
  const reminders = remindersFor(records, today)
    .filter((r) => r.daysAway > 0)
    .map((r) => ({ title: r.event.title, date: r.event.due_date, days_away: r.daysAway }));
  const chores_today = choresFor(records, today, today);
  const tasks_due = (records.tasks ?? []).filter((t) => !t.done && t.due_date && t.due_date <= addDays(today, 3)).sort(byDue);
  const decisions_open = (records.decisions ?? []).filter((d) => !d.done);
  const maintenance_due = maintenanceDue(records, today).map((m) => ({
    title: m.item.title,
    vehicle: m.vehicle?.title,
    days_left: m.daysLeft,
    miles_left: m.milesLeft,
  }));
  const cash_flow = cashFlow(records, today);

  const weights = (records.weigh_ins ?? []).filter((w) => w.weight).sort(byDue);
  const latest = weights.length ? num(weights[weights.length - 1].weight) : null;
  const old = weights.filter((w) => w.due_date && w.due_date <= addDays(today, -30)).pop();
  const change_30d = latest !== null && old ? Math.round((latest - num(old.weight)) * 10) / 10 : null;

  const lines: string[] = [];
  lines.push(
    shift && WORK_SHIFTS.has(String(shift.shift_type))
      ? `Today: ${shift.shift_type} shift${shift.start_time ? ` ${shift.start_time}–${shift.end_time ?? ""}` : ""}.`
      : "Today: off day.",
  );
  if (priorities.length) lines.push(`Priorities: ${priorities.map((p) => p.title).join("; ")}.`);
  if (events_today.length) lines.push(`Events: ${events_today.map((e) => `${e.title}${e.time ? ` at ${e.time}` : ""}`).join("; ")}.`);
  if (reminders.length) lines.push(`Coming up: ${reminders.map((r) => `${r.title} (${friendlyDate(r.date, today)})`).join("; ")}.`);
  if (bills_due_7d.length)
    lines.push(
      `Bills due in 7 days: ${bills_due_7d
        .map((b) => `${b.title} ${money(b.collection === "debts" ? b.min_payment : b.amount)} ${friendlyDate(b.due_date, today)}`)
        .join("; ")}.`,
    );
  if (overdue.length) lines.push(`Overdue: ${overdue.map((o) => o.title).join("; ")}.`);
  if (chores_today.length) lines.push(`Chores: ${chores_today.map((c) => c.title).join("; ")}.`);
  if (tasks_due.length) lines.push(`Tasks due soon: ${tasks_due.map((t) => `${t.title} (${friendlyDate(t.due_date, today)})`).join("; ")}.`);
  if (maintenance_due.length) lines.push(`Car: ${maintenance_due.map((m) => m.title).join("; ")} due.`);
  if (cash_flow.next_payday)
    lines.push(
      `Cash to payday (${friendlyDate(cash_flow.next_payday, today)}): ${money(cash_flow.available)} available, ${money(cash_flow.total_out)} going out, ${money(cash_flow.projected)} left.`,
    );
  if (decisions_open.length) lines.push(`Open decisions: ${decisions_open.map((d) => d.title).join("; ")}.`);

  return {
    date: today,
    shift: shift ? { type: String(shift.shift_type), start: shift.start_time, end: shift.end_time, title: shift.title } : null,
    priorities,
    checklist_pending,
    bills_due_7d,
    overdue,
    events_today,
    reminders,
    chores_today,
    tasks_due,
    decisions_open,
    maintenance_due,
    cash_flow,
    weight: { latest, change_30d },
    brief: lines.join(" "),
  };
}

/** Everything with a due date inside [from, to], used for "what's due this week". */
export function dueBetween(records: Records, from: ISODate, to: ISODate): RecordItem[] {
  const out: RecordItem[] = [];
  for (const [key, list] of Object.entries(records)) {
    if (["weigh_ins", "fitness_tests", "service_log", "accounts", "vehicles", "shifts", "checklist"].includes(key)) continue;
    for (const r of list) if (!r.done && r.due_date && r.due_date >= from && r.due_date <= to) out.push(r);
  }
  return out.sort(byDue);
}
