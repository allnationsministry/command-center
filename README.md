# Command Center

A private, single-user personal command center: native-feeling dark Apple-style UI (sidebar on desktop, tab bar on iPhone), Jarvis command bar (type or voice), and a REST API your outside AI assistant can read and write.

- **Modules:** Today · Schedule · Money · Cleaning · Car · Fitness · Goals & Tasks · Activity log
- **Every item** has a checkbox (done / paid), comment, due date and history. Recurring items (bills, debts, paydays, chores, checklist, car service) roll forward when checked off.
- **Every change** (web, Jarvis, API, import) is logged with source, actor and timestamp, and can be undone.
- **PWA:** on iPhone use Safari → Share → Add to Home Screen.
- **No personal data in the repo.** Everything lives in the SQLite database in `DATA_DIR`.

## Stack

React + Vite + Framer Motion front end; Node (Express 5) + SQLite (better-sqlite3) back end; passkeys via SimpleWebAuthn; Jarvis via the Anthropic API (Claude), with a built-in rule parser as fallback.

```
server/   API, auth, data store, Jarvis
shared/   schema (collections & fields), date + recurrence helpers, summary logic
src/      React app (modules/, components/)
public/   manifest, service worker, icons
```

## Run locally

```bash
npm install
cp .env.example .env      # set OWNER_EMAIL and API_TOKEN at least
npm run dev               # API on :3001, app on http://localhost:5173
```

Sign in with your `OWNER_EMAIL`. Without `RESEND_API_KEY` the magic link is printed in the server terminal. After signing in, open **Settings (gear) → Add passkey** so you can use Face ID / Touch ID from then on.

Optional: `npm run demo-seed` fills an *empty* database with generic sample data.

Other scripts: `npm test` (server tests), `npm run typecheck`, `npm run build`, `npm start` (production server; serves `dist/`).

## Configuration (server secrets / env vars)

| Variable | Purpose |
|---|---|
| `APP_URL` | Public HTTPS origin, e.g. `https://cc.example.com`. Passkeys and magic links are bound to it. |
| `OWNER_EMAIL` | The only address allowed to sign in. |
| `API_TOKEN` | Bearer token for the REST API (32+ random chars: `openssl rand -hex 32`). |
| `ANTHROPIC_API_KEY` | Enables free-form Jarvis commands. Optional `ANTHROPIC_MODEL` (default `claude-opus-5-5`). |
| `APP_TIMEZONE` | IANA zone for "today", recurrences and the morning brief, e.g. `America/Los_Angeles`. |
| `RESEND_API_KEY`, `MAIL_FROM` | Email delivery for magic links (optional). |
| `DATA_DIR` | Where the SQLite file lives. Mount persistent storage here. |
| `PORT` | Default `3001`. |

## Deploy

Any host that runs a Docker container with a persistent volume works (Fly.io, Railway, Render, a VPS):

```bash
docker build -t command-center .
docker run -d -p 3001:3001 -v cc-data:/data --env-file .env -e NODE_ENV=production command-center
```

Put it behind HTTPS on a stable domain (passkeys require it) and set `APP_URL` to that origin. Back up `DATA_DIR` (or use **Export** regularly).

## Jarvis

Commands like `paid Xfinity`, `paid credit card 200`, `cleaned bathroom`, `what's due this week`, `add oil change Feb 1`, `weighed 182.4`, `mileage 48900`, `swing shift Friday`, `brief`. With `ANTHROPIC_API_KEY` set, Claude turns the command into tool calls against your data (manual tool-use loop, low effort, server-side refusal fallback) and confirms in one line. Without it, a rule-based parser handles the common patterns. Every Jarvis command is one undoable batch. Voice uses the browser's speech recognition (Safari on iOS supports it).

## REST API

All endpoints take either the browser session or `Authorization: Bearer $API_TOKEN`. Add `X-Actor: <name>` to label changes in the activity log (source is recorded as `api`).

| Method & path | What it does |
|---|---|
| `GET /api/summary` | Morning brief as JSON, with a `brief` sentence. `?format=text` gives plain text, `?date=YYYY-MM-DD` picks a day. |
| `GET /api/state` | All records, grouped by collection, plus last-updated stamps |
| `GET /api/schema` | Collections, fields and modules |
| `GET /api/:collection` | List (`?q=`, `?due_before=`, `?include_done=0`, `?limit=`) |
| `POST /api/:collection` | Create (object or array) |
| `GET /api/:collection/:id` | One record, with its history |
| `PATCH /api/:collection/:id` | Update fields |
| `DELETE /api/:collection/:id` | Delete (soft, undoable) |
| `POST /api/:collection/:id/complete` | Mark done / paid. Body: `{amount?, mileage?, cost?, date?, note?}` |
| `POST /api/:collection/:id/uncomplete` | Reverse the last completion |
| `POST /api/jarvis` | `{ "text": "paid Xfinity" }` |
| `POST /api/import` | `{ "collections": { "bills": [...], ... } }`. Records with a known `id` are updated, the rest created. `?mode=replace` replaces the listed collections. |
| `GET /api/export` | Everything as JSON (`?activity=1` adds the log) |
| `GET /api/activity` | Change log (`?collection=`, `?record_id=`, `?limit=`, `?before=`) |
| `POST /api/activity/:id/undo` | Undo that change (and its batch) |

**Collections:** `priorities`, `checklist`, `decisions`, `shifts`, `events`, `accounts`, `bills`, `debts`, `income`, `chores`, `vehicles`, `maintenance`, `service_log`, `weigh_ins`, `fitness_tests`, `fitness_goals`, `goals`, `tasks`.

Every record has `id, title, done, due_date, comment, last_done, created_at, updated_at`, plus collection fields. See `shared/schema.ts` or `GET /api/schema`. Log-style collections (`weigh_ins`, `fitness_tests`, `service_log`) use `due_date` as the entry date.

```bash
curl -H "Authorization: Bearer $API_TOKEN" https://cc.example.com/api/summary?format=text
curl -H "Authorization: Bearer $API_TOKEN" -H "Content-Type: application/json" \
     -d '{"title":"Oil change","due_date":"2027-02-01"}' https://cc.example.com/api/events
```

## Security notes

- Nothing is reachable without a session or the bearer token. The page is `noindex`, and `robots.txt` disallows everything.
- Session cookies are httpOnly, SameSite=Lax, and Secure in production. Browser writes are origin-checked.
- Magic links are single-use and expire after 15 minutes. Only hashes are stored. Requests are rate-limited and never reveal whether an address is valid.
- Rotate `API_TOKEN` by changing the secret and restarting.
