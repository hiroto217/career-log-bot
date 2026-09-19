-- Source of truth for the schema. Mirrored into src/db/migrations/000N_*.sql.

CREATE TABLE users (
  line_user_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  current_main_project_id INTEGER REFERENCES projects(id),
  view_as_user_id TEXT REFERENCES users(line_user_id),
  pending_action TEXT CHECK (pending_action IN
    ('awaiting_profile_name','awaiting_main_project_name','awaiting_profile_name_update')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(line_user_id),
  display_name TEXT,
  career_summary TEXT,
  skills_summary TEXT,
  self_pr TEXT,
  education TEXT,
  certifications TEXT,
  company_name TEXT,
  main_project_summary TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(line_user_id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('main','spot','past')),
  consolidated_summary TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name)
);
CREATE INDEX idx_projects_user ON projects(user_id);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(line_user_id),
  trigger TEXT NOT NULL CHECK (trigger IN ('friday_reminder','adhoc')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','awaiting_confirmation','completed','abandoned')),
  phase TEXT NOT NULL DEFAULT 'opening' CHECK (phase IN ('opening','followup','confirm')),
  opening_index INTEGER NOT NULL DEFAULT 0,
  turn_count INTEGER NOT NULL DEFAULT 0,
  main_project_snapshot_id INTEGER REFERENCES projects(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sessions_user_status ON sessions(user_id, status);

CREATE TABLE conversation_turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  turn_number INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('bot','user')),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_turns_session ON conversation_turns(session_id);

CREATE TABLE entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(line_user_id),
  session_id INTEGER REFERENCES sessions(id),
  project_id INTEGER NOT NULL REFERENCES projects(id),
  period_start TEXT,
  period_end TEXT,
  role TEXT,
  technologies TEXT,
  task_summary TEXT NOT NULL,
  achievements TEXT,
  process TEXT,
  include_in_document INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL CHECK (source IN ('friday_reminder','adhoc','manual','imported')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_entries_user ON entries(user_id);
CREATE INDEX idx_entries_project ON entries(project_id);

CREATE TABLE processed_webhook_events (
  event_id TEXT PRIMARY KEY,
  processed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE error_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  context TEXT NOT NULL,
  message TEXT NOT NULL,
  notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_error_notifications_created ON error_notifications(created_at);
