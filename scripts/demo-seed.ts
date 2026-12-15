// Fills an EMPTY database with generic sample data so you can try the app.
// Usage (with `npm run dev` running):  API_TOKEN=... npm run demo-seed -- http://localhost:8787
// Refuses to run if the database already has records (pass --force to override).
import { addDays, todayIn } from "../shared/dates.ts";

const base = process.argv.find((a) => /^https?:\/\//.test(a)) ?? "http://localhost:8787";
const token = process.env.API_TOKEN;
if (!token) {
  console.error("Set API_TOKEN to the same value the server uses.");
  process.exit(1);
}
async function api(path: string, init: RequestInit = {}) {
  const r = await fetch(base + path, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Actor": "demo-seed" } });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const t = todayIn(process.env.APP_TIMEZONE || "America/Los_Angeles");
const d = (n: number) => addDays(t, n);
const shifts = Array.from({ length: 21 }, (_, i) => i).flatMap((i) => {
  const wd = new Date(d(i) + "T12:00:00Z").getUTCDay();
  if (wd === 0 || wd === 6) return [{ due_date: d(i), shift_type: "off" }];
  return [{ due_date: d(i), shift_type: wd % 2 ? "day" : "swing", start_time: wd % 2 ? "07:00" : "15:00", end_time: wd % 2 ? "15:30" : "23:30" }];
});

const payload = {
    collections: {
      priorities: [{ title: "Finish quarterly report", rank: 1 }, { title: "Call the insurance company", rank: 2 }, { title: "30-minute run", rank: 3 }],
      checklist: [{ title: "Drink 3L water", due_date: t }, { title: "Read 20 pages", due_date: t, time_of_day: "evening" }, { title: "Stretch", due_date: t, time_of_day: "morning" }],
      decisions: [{ title: "Renew lease or move?", options: "Renew (+4%) / Move closer to work", due_date: d(20) }],
      shifts,
      events: [{ title: "Dentist", kind: "appointment", due_date: d(2), time: "09:30" }, { title: "Friend's birthday dinner", due_date: d(6), time: "19:00" }],
      accounts: [{ title: "Checking", kind: "checking", balance: 2450.12 }, { title: "Savings", kind: "savings", balance: 8200 }],
      bills: [
        { title: "Internet", amount: 79.99, due_date: d(3) },
        { title: "Electric", amount: 112.4, due_date: d(6) },
        { title: "Phone", amount: 65, due_date: d(12), autopay: true },
        { title: "Rent", amount: 1650, due_date: d(16) },
      ],
      debts: [{ title: "Credit card", balance: 3200, min_payment: 95, apr: 22.9, due_date: d(9) }, { title: "Car loan", balance: 11800, min_payment: 310, apr: 5.4, due_date: d(18) }],
      income: [{ title: "Paycheck", amount: 2100, due_date: d(10), recurrence: "biweekly" }],
      chores: [
        { title: "Clean bathroom", recurrence: "weekly", room: "Bathroom", due_date: d(-1), minutes: 30 },
        { title: "Vacuum", recurrence: "weekly", due_date: d(2), minutes: 20 },
        { title: "Change bed sheets", recurrence: "weekly", room: "Bedroom", due_date: d(4) },
        { title: "Clean fridge", recurrence: "monthly", room: "Kitchen", due_date: d(9) },
        { title: "Wash windows", recurrence: "quarterly", due_date: d(30) },
      ],
      vehicles: [{ id: "demo-car", title: "Daily driver", year: 2019, make: "Generic", model: "Sedan", mileage: 48250, mileage_date: d(-3) }],
      maintenance: [
        { title: "Oil change", vehicle_id: "demo-car", kind: "oil", interval_miles: 5000, interval_months: 6, last_date: addDays(t, -170), last_mileage: 43600 },
        { title: "Tire rotation", vehicle_id: "demo-car", kind: "rotation", interval_miles: 6000, interval_months: 6, last_date: addDays(t, -60), last_mileage: 46000 },
        { title: "Wiper blades", vehicle_id: "demo-car", kind: "wipers", interval_months: 12, last_date: addDays(t, -300) },
      ],
      weigh_ins: Array.from({ length: 12 }, (_, i) => ({ due_date: d(-77 + i * 7), weight: Math.round((190 - i * 0.7 + (i % 3) * 0.4) * 10) / 10, body_fat: i % 4 === 0 ? 22 - i * 0.2 : null })),
      fitness_tests: [{ title: "Baseline test", due_date: d(-60), run_time: "16:40", run_distance: 1.5, pushups: 38, situps: 45 }],
      fitness_goals: [{ title: "Reach 180 lb", metric: "weight", target: "180", start_value: "190", due_date: d(90) }, { title: "60 push-ups", metric: "pushups", target: "60", start_value: "38" }],
      goals: [{ title: "Emergency fund to $10k", progress: 82, category: "Money" }, { title: "Learn Spanish basics", progress: 30, category: "Growth" }],
      tasks: [{ title: "Book flights for spring trip", due_date: d(5), priority: "high" }, { title: "Renew passport", due_date: d(25) }, { title: "Back up laptop" }],
    },
};

const state = await api("/api/state");
if (Object.values(state.records as Record<string, unknown[]>).some((l) => l.length) && !process.argv.includes("--force")) {
  console.error("Database is not empty; refusing to seed. Pass --force to add samples anyway.");
  process.exit(1);
}
const out = await api("/api/import", { method: "POST", body: JSON.stringify(payload) });
console.log("Seeded:", out.stats);
