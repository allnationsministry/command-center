// End-to-end checks of the HTTP layer (auth, origin check, CRUD, summary, import/export)
// using the same Hono app the Worker runs, backed by in-memory SQLite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openNodeDb } from "./db-node.ts";
import { createApp } from "./app.ts";
import { initConfig } from "./config.ts";

const TOKEN = "test_token_0123456789abcdef0123456789";
initConfig({ APP_URL: "https://cc.example.test", API_TOKEN: TOKEN, OWNER_EMAIL: "owner@example.test", APP_TIMEZONE: "America/Los_Angeles" });
const U = "https://cc.example.test";
const bearer = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", "X-Actor": "assistant" };

test("API requires auth and rejects wrong tokens", async () => {
  const { app } = createApp(openNodeDb());
  assert.equal((await app.request(`${U}/api/state`)).status, 401);
  const bad = await app.request(`${U}/api/state`, { headers: { Authorization: "Bearer nope" } });
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).error, "Invalid token");
  assert.equal((await app.request(`${U}/api/state`, { headers: bearer })).status, 200);
});

test("token CRUD, complete, activity log, summary, export/import", async () => {
  const { app } = createApp(openNodeDb());
  const created = await app.request(`${U}/api/bills`, { method: "POST", headers: bearer, body: JSON.stringify({ title: "Internet", amount: 80, due_date: "2027-01-05" }) });
  assert.equal(created.status, 201);
  const bill = await created.json();
  const paid = await (await app.request(`${U}/api/bills/${bill.id}/complete`, { method: "POST", headers: bearer })).json();
  assert.equal(paid.due_date, "2027-02-05");
  const one = await (await app.request(`${U}/api/bills/${bill.id}`, { headers: bearer })).json();
  assert.equal(one.history[0].source, "api");
  assert.equal(one.history[0].actor, "assistant");
  const brief = await app.request(`${U}/api/summary?format=text&date=2027-02-01`, { headers: bearer });
  assert.match(await brief.text(), /Internet/);
  const dump = await (await app.request(`${U}/api/export`, { headers: bearer })).json();
  const { app: app2 } = createApp(openNodeDb());
  const imp = await app2.request(`${U}/api/import`, { method: "POST", headers: bearer, body: JSON.stringify(dump) });
  assert.equal(imp.status, 200);
  const bills = await (await app2.request(`${U}/api/bills`, { headers: bearer })).json();
  assert.equal(bills[0].title, "Internet");
  const bad = await app.request(`${U}/api/bills`, { method: "POST", headers: bearer, body: "{oops" });
  assert.equal(bad.status, 400);
});

test("jarvis rules work over HTTP without an LLM key", async () => {
  const { app } = createApp(openNodeDb());
  await app.request(`${U}/api/bills`, { method: "POST", headers: bearer, body: JSON.stringify({ title: "Xfinity", amount: 80, due_date: "2027-01-05" }) });
  const r = await (await app.request(`${U}/api/jarvis`, { method: "POST", headers: bearer, body: JSON.stringify({ text: "paid Xfinity" }) })).json();
  assert.match(r.reply, /Xfinity paid/);
});

test("magic link sign-in sets a session; cross-origin browser writes are blocked", async () => {
  const { app } = createApp(openNodeDb());
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => void logs.push(a.join(" "));
  const req = await app.request(`${U}/auth/magic/request`, { method: "POST", headers: { "Content-Type": "application/json", Origin: U }, body: JSON.stringify({ email: "owner@example.test" }) });
  console.log = orig;
  assert.equal(req.status, 200);
  const link = /https:\/\/\S+/.exec(logs.join("\n"))![0];
  const verify = await app.request(link.replace("https://cc.example.test", U));
  assert.equal(verify.status, 302);
  const cookie = verify.headers.get("set-cookie")!.split(";")[0];
  assert.match(cookie, /^cc_session=/);
  const status = await (await app.request(`${U}/auth/status`, { headers: { Cookie: cookie } })).json();
  assert.equal(status.authenticated, true);
  const ok = await app.request(`${U}/api/tasks`, { method: "POST", headers: { Cookie: cookie, Origin: U, "Content-Type": "application/json" }, body: JSON.stringify({ title: "x" }) });
  assert.equal(ok.status, 201);
  const evil = await app.request(`${U}/api/tasks`, { method: "POST", headers: { Cookie: cookie, Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(evil.status, 403);
  const reused = await app.request(link);
  assert.equal(reused.headers.get("location"), "/?login=expired");
});
