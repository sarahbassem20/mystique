# Mystique Aesthetic — Staff Portal Backend (Deployment Edition)

Same API as before (login, shared task state, real-time sync via SSE) —
rewritten to run on a **free, no-credit-card** stack that actually keeps
your data:

- **Render** — hosts the Express server as a real, continuously-running
  process (not a serverless function), so your SSE real-time sync works.
- **Turso** — a free hosted SQLite-compatible database. Render's free tier
  wipes local files on every restart, so the old local `mystique.db` file
  approach would have quietly lost data; Turso fixes that by storing the
  database off Render's disk entirely.

Neither service asks for a credit card on their free tier.

---

## 1. Create your free Turso database

1. Go to **turso.tech** and sign up (GitHub login works, no card needed).
2. Create a database (via their web dashboard, or the CLI: `turso db create mystique-clinic`).
3. Grab two values from the database's dashboard page:
   - **Database URL** — looks like `libsql://mystique-clinic-yourname.turso.io`
   - **Auth Token** — click "Create Token" if one isn't already shown.

Keep both handy — you'll paste them into Render in step 3.

## 2. Push this project to GitHub

```bash
cd mystique-backend        # this folder
git init
git add .
git commit -m "Backend for Mystique Aesthetic staff portal"
```

Create a new **empty** repo on GitHub (no README/license, to avoid conflicts), then:

```bash
git remote add origin https://github.com/YOUR_USERNAME/mystique-backend.git
git branch -M main
git push -u origin main
```

(`.gitignore` already excludes `node_modules/`, `.env`, and any local `.db` files.)

## 3. Deploy on Render (free, no card)

1. Go to **render.com** → sign up with GitHub (no card required for the free tier).
2. **New +** → **Web Service** → connect the GitHub repo you just pushed.
3. Fill in:
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free
4. Under **Environment Variables**, add:
   - `TURSO_DATABASE_URL` = the `libsql://...` URL from step 1
   - `TURSO_AUTH_TOKEN` = the token from step 1
5. Click **Create Web Service**.

Render builds and deploys automatically. After a minute or two you'll get a
permanent URL like:

```
https://mystique-clinic-backend.onrender.com
```

That's your production API base — it has HTTPS by default and doesn't
change between deploys.

## 4. Point your frontend at it

In your `index.html`, find this line near the top of the main `<script>` block:

```js
const API_BASE = 'http://localhost:3000/api';
```

Change it to your Render URL:

```js
const API_BASE = 'https://mystique-clinic-backend.onrender.com/api';
```

Re-open `index.html` (or re-upload it wherever you're serving it from) — the
whole staff portal now talks to your permanent backend instead of your laptop.

## 5. (Optional) Keep it from sleeping

Render's free tier spins your service down after 15 minutes with no
requests, then takes ~30–60 seconds to wake back up on the next request.
For a small internal tool this is usually fine — staff just experience a
slow *first* load of the day. If you want it to feel closer to always-on:

- Create a free account at **cron-job.org** or **UptimeRobot**.
- Point it at `https://mystique-clinic-backend.onrender.com/api/health`
  every 10 minutes.
- This keeps the service warm during your clinic's working hours. It won't
  make it *truly* 24/7 always-warm on a free plan (Render still enforces
  its own limits), but it eliminates the cold-start delay for daily use.

Render's free tier also grants 750 instance-hours/month per workspace —
comfortably enough for one always-warm small service, since a month has
~730 hours total.

## API Reference (unchanged)

| Method | Endpoint                     | Auth | Body                     | Description                                   |
|--------|-------------------------------|------|---------------------------|------------------------------------------------|
| POST   | `/api/auth/login`             | —    | `{ username, password }`  | Returns `{ token, user }`                       |
| POST   | `/api/auth/logout`            | ✅   | —                          | Invalidates the current session token           |
| GET    | `/api/auth/me`                | ✅   | —                          | Confirms the token is valid; returns the user   |
| GET    | `/api/tasks`                  | ✅   | —                          | Returns `{ tasks: [...] }`                      |
| PUT    | `/api/tasks/:id/complete`     | ✅   | `{ completed: true|false }` | Marks a task complete/incomplete                |
| GET    | `/api/tasks/stream`           | ✅ (`?token=`) | —                | SSE stream — pushes updates in real time        |
| GET    | `/api/health`                 | —    | —                          | Plain uptime check (for the pinger above)       |

## What changed from the local version, and why

| | Before | Now | Why |
|---|---|---|---|
| Database | `better-sqlite3`, local `mystique.db` file | `@libsql/client` (Turso), same SQL | Render's free disk is wiped on every restart — a local file silently loses data |
| Hosting target | (your laptop) | Render free web service | Real always-running process — required for SSE; no card needed |
| `vercel.json` | present | **remove it / ignore it** | Vercel runs Express as short-lived serverless functions, which is incompatible with a persistent DB connection and long-lived SSE streams. It's not part of this deployment path. |

## Local development

```bash
cp .env.example .env
# .env already defaults to a local file-based DB — no Turso account needed for local dev
npm install
npm run dev
```

The same code runs identically locally (against a plain local SQLite file)
and in production (against Turso) — only the `TURSO_DATABASE_URL` /
`TURSO_AUTH_TOKEN` environment variables change.
