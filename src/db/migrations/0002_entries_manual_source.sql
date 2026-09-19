-- Adds 'manual' to entries.source (web-app manual additions) and an
-- updated_at column. SQLite can't ALTER a CHECK constraint in place, so this
-- rebuilds the table.

CREATE TABLE entries_new (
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
  source TEXT NOT NULL CHECK (source IN ('friday_reminder','adhoc','manual')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO entries_new
  (id, user_id, session_id, project_id, period_start, period_end, role, technologies, task_summary, achievements, source, created_at, updated_at)
SELECT id, user_id, session_id, project_id, period_start, period_end, role, technologies, task_summary, achievements, source, created_at, created_at
FROM entries;

DROP TABLE entries;
ALTER TABLE entries_new RENAME TO entries;

CREATE INDEX idx_entries_user ON entries(user_id);
CREATE INDEX idx_entries_project ON entries(project_id);
