-- Campus IT Support ServiceHub - Relational SQLite Schema
-- CSE362c / CSE5531 | Fall 2026
-- Uses STRICT tables, primary keys, foreign keys, CHECK constraints, and indexes.
-- Note: PRAGMA foreign_keys = ON must be enabled on every database connection.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) >= 2),
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('student', 'staff')),
  password_salt TEXT NOT NULL CHECK (length(password_salt) = 32),
  password_hash TEXT NOT NULL CHECK (length(password_hash) = 64),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE IF NOT EXISTS categories (
  code TEXT PRIMARY KEY NOT NULL,
  label TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_staff_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 5 AND 120),
  description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 10 AND 2000),
  category_code TEXT NOT NULL REFERENCES categories(code) ON DELETE RESTRICT,
  location TEXT NOT NULL CHECK (length(trim(location)) BETWEEN 2 AND 100),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Progress', 'Resolved')),
  resolution_note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TEXT,
  CHECK (
    status <> 'Resolved'
    OR (resolution_note IS NOT NULL AND length(trim(resolution_note)) > 0)
  )
) STRICT;

CREATE TABLE IF NOT EXISTS ticket_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
  ticket_ref INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('CREATED', 'STATUS_UPDATED', 'DELETED')),
  old_status TEXT,
  new_status TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE INDEX IF NOT EXISTS idx_tickets_reporter ON tickets(reporter_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_category ON tickets(category_code);
CREATE INDEX IF NOT EXISTS idx_audit_ticket_ref ON ticket_audit_log(ticket_ref);
