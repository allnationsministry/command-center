# Command Center

A private, single-user personal command center: native-feeling dark Apple-style UI (sidebar on desktop, tab bar on iPhone), Jarvis command bar (type or voice), and a REST API your outside AI assistant can read and write.

- **Modules:** Today · Schedule · Money · Cleaning · Car · Fitness · Goals & Tasks · Activity log
- **Every item** has a checkbox (done / paid), comment, due date and history. Recurring items (bills, debts, paydays, chores, checklist, car service) roll forward when checked off.
- **Every change** (web, Jarvis, API, import) is logged with source, actor and timestamp, and can be undone.
- **PWA:** on iPhone use Safari → Share → Add to Home Screen.
- **No personal data in the repo.** Everything lives in the app's database on Cloudflare; secrets are set as Cloudflare secrets.

## Stack

Runs entirely on **Cloudflare**: a Worker serves the React app (Workers Static Assets) and the API; all data lives in one SQLite-backed **Durable Object**. React + Vite + Framer Motion front end; Hono for routing; passkeys via SimpleWebAuthn; Jarvis via the Anthropic API (Claude), with a built-in rule parser as fallback. Fits the Workers free plan.

```
worker/   Cloudflare entry: static assets + routes /api and /auth to the Durable Object
server/   API, auth, data store, Jarvis (runtime-independent; tests run it on Node)
shared/   schema (collections & fields), date + recurrence helpers, summary logic
src/      React app (modules/, components/)
public/   manifest, service worker, icons, _headers (security headers / CSP)
```

## Deploy to Cloudflare

The custom domain is set in `wrangler.jsonc` (`routes` and `APP_URL`). The domain's DNS must be on the same Cloudflare account; Cloudflare then creates the DNS record and HTTPS certificate itself.

**Option 1: from the dashboard (no local tools).**
1. Workers & Pages → **Create** → **Import a repository** → pick this repo and branch.
2. Build command `npm run build`, deploy command `npx wrangler deploy`. Save and deploy.
3. Worker → **Settings → Variables and Secrets**, add these as **Secret**: `OWNER_EMAIL`, `API_TOKEN`, and optionally `XAI_API_KEY` (or `ANTHROPIC_API_KEY`), `JARVIS_INSTRUCTIONS`, `RESEND_API_KEY`, `MAIL_FROM`. Redeploy once after adding them.

**Option 2: from a terminal.**
```bash
npm install
npx wrangler login
npx wrangler secret put OWNER_EMAIL
npx wrangler secret put API_TOKEN          # openssl rand -hex 32
npx wrangler secret put ANTHROPIC_API_KEY  # optional
npm run deploy
```

Then open your domain, sign in with `OWNER_EMAIL` and add a passkey in **Settings**. Without `RESEND_API_KEY`, the sign-in link is printed in the Worker's logs (dashboard → Worker → **Logs**, or `npx wrangler tail`). Use **Export** now and then for a backup.

## Run locally

```bash
npm install
cp .dev.vars.example .dev.vars   # set OWNER_EMAIL and API_TOKEN at least
npm run dev                      # Worker on :8787 (local Durable Object), app with hot reload on http://localhost:5173
```

The magic link is printed in the terminal. `API_TOKEN=... npm run demo-seed` fills an *empty* local database with generic sample data. Other scripts: `npm test`, `npm run typecheck`, `npm run build`.

## Configuration

| Variable | Kind | Purpose |
|---|---|---|
| `APP_URL` | var (`wrangler.jsonc`) | Public HTTPS origin. Passkeys and magic links are bound to it. |
| `APP_TIMEZONE` | var (`wrangler.jsonc`) | IANA zone for "today", recurrences and the morning brief. |
| `OWNER_EMAIL` | secret | The only address allowed to sign in. |
| `API_TOKEN` | secret | Bearer token for the REST API (32+ random chars: `openssl rand -hex 32`). |
| `XAI_API_KEY` | secret | Makes Jarvis use **Grok** (xAI) for free-form commands. Optional `XAI_MODEL` (default `grok-4.7`). Used first if set. |
| `ANTHROPIC_API_KEY` | secret | Makes Jarvis use **Claude** instead (when no xAI key is set). Optional `ANTHROPIC_MODEL` (default `claude-opus-5-5`). |
| `JARVIS_INSTRUCTIONS` | secret | Optional personality/style for Jarvis, e.g. your Grok bot's custom instructions. |
| `RESEND_API_KEY`, `MAIL_FROM` | secret | Email delivery for magic links (optional). |

## Jarvis

Commands like `paid Xfinity`, `paid credit card 200`, `cleaned bathroom`, `what's due this week`, `add oil change Feb 1`, `weighed 182.4`, `mileage 48900`, `swing shift Friday`, `brief`. With `XAI_API_KEY` set, Grok (via xAI's Responses API) turns the command into tool calls against your data and confirms in one line; with only `ANTHROPIC_API_KEY`, Claude does (manual tool-use loop, low effort, server-side refusal fallback). `JARVIS_INSTRUCTIONS` adds your own personality. If the AI call fails, the rule parser takes over. Without it, a rule-based parser handles the common patterns. Every Jarvis command is one undoable batch. Voice uses the browser's speech recognition (Safari on iOS supports it).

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
curl -H "Authorization: Bearer $API_TOKEN" https://command.theblock.family/api/summary?format=text
curl -H "Authorization: Bearer $API_TOKEN" -H "Content-Type: application/json" \
     -d '{"title":"Oil change","due_date":"2027-02-01"}' https://command.theblock.family/api/events
```

## Security notes

- Nothing is reachable without a session or the bearer token. The page is `noindex`, and `robots.txt` disallows everything.
- Session cookies are httpOnly, SameSite=Lax, and Secure in production. Browser writes are origin-checked.
- Magic links are single-use and expire after 15 minutes. Only hashes are stored. Requests are rate-limited and never reveal whether an address is valid.
- Rotate `API_TOKEN` by changing the secret (Cloudflare applies it right away).
