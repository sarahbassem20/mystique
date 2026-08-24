/**
 * Mystique Aesthetic — Staff Portal Backend
 * ------------------------------------------------
 * Express + Turso (libSQL, hosted SQLite-compatible DB) server providing:
 *   - Multi-user login (4 staff members) with token-based sessions
 *   - Shared, persistent task state (who completed what, and when)
 *   - Real-time sync across logged-in staff via Server-Sent Events (SSE)
 *
 * WHY TURSO INSTEAD OF A LOCAL .db FILE:
 * Free hosts like Render wipe local disk writes on every restart/redeploy/
 * sleep cycle. Turso is a real hosted database, so your data survives
 * indefinitely — and it uses the same SQL you already know, so nothing
 * about your schema or queries changes, just how the client connects.
 *
 * Local dev: set TURSO_DATABASE_URL=file:./mystique.db (no auth token
 * needed) and this same code runs against a plain local SQLite file.
 * Production: set TURSO_DATABASE_URL + TURSO_AUTH_TOKEN from your Turso
 * dashboard, and it talks to your hosted database instead.
 *
 * Run:
 *   npm install
 *   npm start        (or: node server.js)
 */

const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { createClient } = require('@libsql/client');

const PORT = process.env.PORT || 3000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

if (!process.env.TURSO_DATABASE_URL) {
  console.error(
    'Missing TURSO_DATABASE_URL. Set it to "file:./mystique.db" for local dev,\n' +
    'or to your libsql://... URL from the Turso dashboard for production.'
  );
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Database setup
// ---------------------------------------------------------------------------
const db = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN, // undefined is fine for local "file:" URLs
});

async function initDb() {
  await db.batch(
    [
      `CREATE TABLE IF NOT EXISTS users (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        username      TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        display_name  TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token      TEXT PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS tasks (
        id           TEXT PRIMARY KEY,
        title        TEXT NOT NULL,
        is_completed INTEGER NOT NULL DEFAULT 0,
        completed_by TEXT,
        completed_at TEXT
      )`,
    ],
    'write'
  );

  // --- Seed staff accounts (idempotent) -------------------------------
  // Passwords match the original client-side demo credentials.
  // CHANGE THESE before using this in a real clinic environment.
  const STAFF = [
    { username: 'shahd', password: 'shahd.mystique', displayName: 'Shahd' },
    { username: 'aya', password: 'aya.mystique', displayName: 'Aya' },
    { username: 'jomana', password: 'jomana.mystique', displayName: 'Jomana' },
    { username: 'yostina', password: 'yostina.mystique', displayName: 'Yostina' },
  ];
  for (const s of STAFF) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO users (username, password_hash, display_name) VALUES (?, ?, ?)`,
      args: [s.username, bcrypt.hashSync(s.password, 10), s.displayName],
    });
  }

  // --- Seed tasks (idempotent) ----------------------------------------
  const SEED_TASKS = [
    { id: 'morning-1', title: 'Reminder for Tomorrow' },
    { id: 'morning-2', title: 'Confirmation' },
    { id: 'night-1', title: 'Reminder' },
    { id: 'night-2', title: 'Follow Up Lost Patients' },
  ];
  for (const t of SEED_TASKS) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO tasks (id, title) VALUES (?, ?)`,
      args: [t.id, t.title],
    });
  }
}

function serializeTask(row) {
  return {
    id: row.id,
    title: row.title,
    isCompleted: !!row.is_completed,
    completedBy: row.completed_by || null,
    completedAt: row.completed_at || null,
  };
}

// ---------------------------------------------------------------------------
// App setup
// ---------------------------------------------------------------------------
const app = express();
app.use(cors());
app.use(express.json());

// --- Auth middleware ---------------------------------------------------
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  // EventSource (used for the SSE task stream) can't set custom headers,
  // so that connection authenticates via ?token=... instead. Every other
  // route uses the Authorization: Bearer header.
  const token = header.startsWith('Bearer ') ? header.slice(7) : (req.query.token || null);
  if (!token) return res.status(401).json({ error: 'Missing Authorization header' });

  try {
    await db.execute({
      sql: `DELETE FROM sessions WHERE expires_at < ?`,
      args: [new Date().toISOString()],
    });

    const result = await db.execute({
      sql: `
        SELECT sessions.token, sessions.expires_at, users.id as user_id,
               users.username, users.display_name
        FROM sessions JOIN users ON users.id = sessions.user_id
        WHERE sessions.token = ?
      `,
      args: [token],
    });

    const session = result.rows[0];
    if (!session || new Date(session.expires_at) < new Date()) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    req.user = {
      id: session.user_id,
      username: session.username,
      displayName: session.display_name,
    };
    req.token = token;
    next();
  } catch (err) {
    console.error('Auth error:', err);
    res.status(500).json({ error: 'Internal auth error' });
  }
}

// ---------------------------------------------------------------------------
// Auth routes
// ---------------------------------------------------------------------------

// POST /api/auth/login  { username, password } -> { token, user }
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'username and password are required' });
  }

  try {
    const result = await db.execute({
      sql: `SELECT * FROM users WHERE username = ?`,
      args: [String(username).trim().toLowerCase()],
    });
    const user = result.rows[0];

    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);

    await db.execute({
      sql: `INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
      args: [token, user.id, now.toISOString(), expires.toISOString()],
    });

    res.json({
      token,
      user: { username: user.username, displayName: user.display_name },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/logout
app.post('/api/auth/logout', requireAuth, async (req, res) => {
  await db.execute({ sql: `DELETE FROM sessions WHERE token = ?`, args: [req.token] });
  res.json({ ok: true });
});

// GET /api/auth/me — used on page load to restore a session
app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: { username: req.user.username, displayName: req.user.displayName } });
});

// ---------------------------------------------------------------------------
// Task routes
// ---------------------------------------------------------------------------

// GET /api/tasks — current state of all tasks (any logged-in staff member)
app.get('/api/tasks', requireAuth, async (req, res) => {
  const result = await db.execute(`SELECT * FROM tasks ORDER BY id`);
  res.json({ tasks: result.rows.map(serializeTask) });
});

// PUT /api/tasks/:id/complete  { completed: true|false }
app.put('/api/tasks/:id/complete', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { completed } = req.body || {};

  const existing = await db.execute({ sql: `SELECT * FROM tasks WHERE id = ?`, args: [id] });
  if (!existing.rows[0]) return res.status(404).json({ error: `Unknown task "${id}"` });

  if (completed) {
    await db.execute({
      sql: `UPDATE tasks SET is_completed = 1, completed_by = ?, completed_at = ? WHERE id = ?`,
      args: [req.user.displayName, new Date().toISOString(), id],
    });
  } else {
    await db.execute({
      sql: `UPDATE tasks SET is_completed = 0, completed_by = NULL, completed_at = NULL WHERE id = ?`,
      args: [id],
    });
  }

  const updated = await db.execute({ sql: `SELECT * FROM tasks WHERE id = ?`, args: [id] });
  const task = serializeTask(updated.rows[0]);

  await broadcastTasks(); // push the new state to every connected client
  res.json({ task });
});

// ---------------------------------------------------------------------------
// Real-time sync via Server-Sent Events
// GET /api/tasks/stream — clients open this after login and receive a
// "tasks" event (full task list) whenever anyone changes a task, plus an
// immediate snapshot on connect.
// ---------------------------------------------------------------------------
const sseClients = new Set();

app.get('/api/tasks/stream', requireAuth, async (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders();

  sseClients.add(res);
  await sendTasksTo(res); // initial snapshot

  const keepAlive = setInterval(() => res.write(':ping\n\n'), 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

async function sendTasksTo(res) {
  const result = await db.execute(`SELECT * FROM tasks ORDER BY id`);
  const payload = JSON.stringify(result.rows.map(serializeTask));
  res.write(`event: tasks\ndata: ${payload}\n\n`);
}

async function broadcastTasks() {
  for (const client of sseClients) await sendTasksTo(client);
}

// Simple uptime endpoint — handy for a free "keep-alive" pinger
// (see README) so the free host wakes up less often.
app.get('/api/health', (req, res) => res.json({ ok: true }));

// ---------------------------------------------------------------------------
initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Mystique Aesthetic backend running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
