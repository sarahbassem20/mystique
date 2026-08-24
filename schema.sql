-- Mystique Aesthetic — Staff Portal
-- Reference schema. server.js runs this automatically on startup (via
-- CREATE TABLE IF NOT EXISTS), so you do NOT need to run this file by
-- hand — it's here for documentation, review, and migration to
-- Postgres if you outgrow SQLite.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT UNIQUE NOT NULL,   -- lowercase login handle, e.g. "aya"
  password_hash TEXT NOT NULL,          -- bcrypt hash
  display_name  TEXT NOT NULL           -- e.g. "Aya" (shown in "Completed by ___")
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,          -- random session token (Bearer auth)
  user_id    INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,             -- ISO 8601
  expires_at TEXT NOT NULL              -- ISO 8601
);

CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY,        -- stable key, e.g. "morning-1"
  title        TEXT NOT NULL,
  is_completed INTEGER NOT NULL DEFAULT 0,  -- 0 = open, 1 = done
  completed_by TEXT,                    -- display name of staff member, or NULL
  completed_at TEXT                     -- ISO 8601 timestamp, or NULL
);

-- Seed data (also handled idempotently in server.js on boot):
--
-- INSERT INTO users (username, password_hash, display_name) VALUES
--   ('shahd',   '<bcrypt hash of shahd.mystique>',   'Shahd'),
--   ('aya',     '<bcrypt hash of aya.mystique>',     'Aya'),
--   ('jomana',  '<bcrypt hash of jomana.mystique>',  'Jomana'),
--   ('yostina', '<bcrypt hash of yostina.mystique>', 'Yostina');
--
-- INSERT INTO tasks (id, title) VALUES
--   ('morning-1', 'Reminder for Tomorrow'),
--   ('morning-2', 'Confirmation'),
--   ('night-1',   'Reminder'),
--   ('night-2',   'Follow Up Lost Patients');

-- ---------------------------------------------------------------------------
-- PostgreSQL equivalent (if you migrate off SQLite later):
-- ---------------------------------------------------------------------------
-- CREATE TABLE users (
--   id            SERIAL PRIMARY KEY,
--   username      TEXT UNIQUE NOT NULL,
--   password_hash TEXT NOT NULL,
--   display_name  TEXT NOT NULL
-- );
--
-- CREATE TABLE sessions (
--   token      TEXT PRIMARY KEY,
--   user_id    INTEGER NOT NULL REFERENCES users(id),
--   created_at TIMESTAMPTZ NOT NULL,
--   expires_at TIMESTAMPTZ NOT NULL
-- );
--
-- CREATE TABLE tasks (
--   id           TEXT PRIMARY KEY,
--   title        TEXT NOT NULL,
--   is_completed BOOLEAN NOT NULL DEFAULT FALSE,
--   completed_by TEXT,
--   completed_at TIMESTAMPTZ
-- );
