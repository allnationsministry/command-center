import { test } from "node:test";
import assert from "node:assert/strict";
import { openNodeDb } from "./db-node.ts";
import { migrate } from "./db.ts";
import { Store } from "./store.ts";
import { initConfig } from "./config.ts";
import { _test } from "./jarvis.ts";
import { addMonths, advance, parseLooseDate } from "../shared/dates.ts";
import { buildSummary, choreScheduledDate } from "../shared/logic.ts";

const web = { source: "web", actor: "test" };
initConfig({ APP_TIMEZONE: "America/Los_Angeles" });
const fresh = () => {
  const db = openNodeDb();
  migrate(db);
  return new Store(db);
};

test("date helpers", () => {
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(advance("2027-03-10", "biweekly"), "2027-03-24");
  assert.equal(advance("2027-03-10", "every:10:days"), "2027-03-20");
  assert.equal(parseLooseDate("Feb 1", "2026-12-15"), "2027-02-01");
  assert.equal(parseLooseDate("12/20", "2026-12-15"), "2026-12-20");
  assert.equal(parseLooseDate("tomorrow", "2026-12-15"), "2026-12-16");
  assert.equal(parseLooseDate("fri", "2026-12-15"), "2026-12-18");
});

test("paying a recurring bill rolls the due date and undo restores it", () => {
  const s = fresh();
  const bill = s.create("bills", { title: "Internet", amount: 80, due_date: "2027-01-05" }, web);
  const paid = s.complete("bills", bill.id, {}, web);
  assert.equal(paid.due_date, "2027-02-05");
  assert.equal(paid.last_paid_amount, 80);
  assert.equal(paid.done, false);
  const back = s.uncomplete("bills", bill.id, web);
  assert.equal(back.due_date, "2027-01-05");
});

test("maintenance completion logs service and bumps mileage, undo reverses all", () => {
  const s = fresh();
  const car = s.create("vehicles", { title: "Car", mileage: 40000 }, web);
  const oil = s.create("maintenance", { title: "Oil change", vehicle_id: car.id, interval_miles: 5000, interval_months: 6 }, web);
  const done = s.complete("maintenance", oil.id, { mileage: 41000, date: "2027-01-01" }, web);
  assert.equal(done.due_mileage, 46000);
  assert.equal(done.due_date, "2027-07-01");
  assert.equal(s.list("service_log").length, 1);
  assert.equal(s.get("vehicles", car.id).mileage, 41000);
  const act = s.activity({ recordId: oil.id })[0];
  s.undoActivity(act.id, web);
  assert.equal(s.list("service_log").length, 0);
  assert.equal(s.get("vehicles", car.id).mileage, 40000);
});

test("delete + undo, and import merge", () => {
  const s = fresh();
  const t = s.create("tasks", { title: "Call bank" }, web);
  s.remove("tasks", t.id, web);
  assert.equal(s.list("tasks").length, 0);
  s.undoActivity(s.activity({ recordId: t.id })[0].id, web);
  assert.equal(s.list("tasks").length, 1);
  const out = s.importAll({ collections: { tasks: [{ id: t.id, title: "Call bank re: card" }, { title: "New" }] } }, { source: "import" });
  assert.deepEqual(out.stats.tasks, { created: 1, updated: 1, deleted: 0 });
  assert.equal(s.get("tasks", t.id).title, "Call bank re: card");
  assert.throws(() => s.create("bills", { amount: "abc" }, web), /number/);
});

test("chores land on off days and summary builds", () => {
  const s = fresh();
  s.create("shifts", { due_date: "2027-01-04", shift_type: "day" }, web);
  s.create("shifts", { due_date: "2027-01-05", shift_type: "swing" }, web);
  const chore = s.create("chores", { title: "Bathroom", due_date: "2027-01-04" }, web);
  assert.equal(choreScheduledDate(s.all(), chore, "2027-01-03"), "2027-01-06");
  const sum = buildSummary(s.all(), "2027-01-04");
  assert.equal(sum.shift?.type, "day");
  assert.match(sum.brief, /day shift/);
});

test("rule parser handles core commands", () => {
  const s = fresh();
  const today = s.today();
  s.create("bills", { title: "Xfinity", amount: 90, due_date: today }, web);
  s.create("chores", { title: "Clean bathroom", due_date: today }, web);
  const ctx = { source: "jarvis" };
  assert.match(_test.runRules(s, "paid Xfinity", ctx).reply, /Xfinity paid/);
  assert.match(_test.runRules(s, "cleaned bathroom", ctx).reply, /Clean bathroom/);
  const add = _test.runRules(s, "add oil change Feb 1", ctx);
  assert.equal(add.changes.length, 1);
  assert.match(_test.runRules(s, "what's due this week", ctx).reply, /due|Nothing/i);
  assert.match(_test.runRules(s, "weighed 182.4", ctx).reply, /182.4/);
  assert.match(_test.runRules(s, "swing shift friday", ctx).reply, /Swing shift set/);
  assert.equal(s.list("shifts").length, 1);
});
