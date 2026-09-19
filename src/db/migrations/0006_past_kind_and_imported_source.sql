-- Adds 'past' to projects.kind and 'imported' to entries.source. Both are
-- CHECK-constraint changes, which SQLite can't ALTER in place — table
-- rebuild required (same technique as 0002), but `projects` is unlike any
-- table rebuilt before it: three other tables (users, sessions, entries)
-- hold a live FOREIGN KEY against it, and D1 always enforces foreign keys
-- (PRAGMA foreign_keys/defer_foreign_keys/legacy_alter_table/writable_schema
-- are all no-ops or rejected on D1 — verified empirically), so a plain
-- "DROP TABLE projects" fails immediately while any real row still
-- references it. The sequence below avoids ever having a live FK reference
-- to a table at the moment it's dropped:
--   1. build the replacement projects table under a temp name
--   2. build the replacement entries table referencing THAT temp name
--      directly (never "projects"), so entries never depends on the old
--      table at all
--   3. drop the old entries (a pure leaf — nothing references it, always safe)
--   4. null out the two *nullable* FK columns that still point at old
--      projects (saving originals in scratch tables first)
--   5. now nothing references old "projects" -> drop it and promote the
--      replacements to their final names (renaming auto-fixes entries'
--      FK text from the temp name to "projects")
--   6. restore the nulled-out FK values (same ids are preserved throughout,
--      so the original values are valid again against the new table)

CREATE TABLE projects_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(line_user_id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('main','spot','past')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name)
);
INSERT INTO projects_new (id, user_id, name, kind, created_at, updated_at)
SELECT id, user_id, name, kind, created_at, updated_at FROM projects;

-- References projects_new (not "projects") so this table never depends on
-- the old projects table that's about to be dropped. Explicit column lists
-- on both sides of the INSERT: production's `entries` has process/
-- include_in_document appended at the end (added via ALTER TABLE ADD COLUMN
-- in migrations 0004/0005), not in the position schema.sql shows for a
-- fresh table — a positional `SELECT *` would silently misalign them.
CREATE TABLE entries_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(line_user_id),
  session_id INTEGER REFERENCES sessions(id),
  project_id INTEGER NOT NULL REFERENCES projects_new(id),
  period_start TEXT, period_end TEXT, role TEXT, technologies TEXT,
  task_summary TEXT NOT NULL, achievements TEXT, process TEXT,
  include_in_document INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL CHECK (source IN ('friday_reminder','adhoc','manual','imported')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO entries_new
  (id, user_id, session_id, project_id, period_start, period_end, role, technologies,
   task_summary, achievements, process, include_in_document, source, created_at, updated_at)
SELECT id, user_id, session_id, project_id, period_start, period_end, role, technologies,
       task_summary, achievements, process, include_in_document, source, created_at, updated_at
FROM entries;

DROP TABLE entries;

CREATE TABLE _migration0006_user_main_project AS
  SELECT line_user_id, current_main_project_id FROM users WHERE current_main_project_id IS NOT NULL;
CREATE TABLE _migration0006_session_snapshot AS
  SELECT id, main_project_snapshot_id FROM sessions WHERE main_project_snapshot_id IS NOT NULL;

UPDATE users SET current_main_project_id = NULL WHERE current_main_project_id IS NOT NULL;
UPDATE sessions SET main_project_snapshot_id = NULL WHERE main_project_snapshot_id IS NOT NULL;

DROP TABLE projects;
ALTER TABLE projects_new RENAME TO projects;
ALTER TABLE entries_new RENAME TO entries;
CREATE INDEX idx_projects_user ON projects(user_id);
CREATE INDEX idx_entries_user ON entries(user_id);
CREATE INDEX idx_entries_project ON entries(project_id);

UPDATE users SET current_main_project_id = (
  SELECT current_main_project_id FROM _migration0006_user_main_project
  WHERE _migration0006_user_main_project.line_user_id = users.line_user_id
) WHERE line_user_id IN (SELECT line_user_id FROM _migration0006_user_main_project);

UPDATE sessions SET main_project_snapshot_id = (
  SELECT main_project_snapshot_id FROM _migration0006_session_snapshot
  WHERE _migration0006_session_snapshot.id = sessions.id
) WHERE id IN (SELECT id FROM _migration0006_session_snapshot);

DROP TABLE _migration0006_user_main_project;
DROP TABLE _migration0006_session_snapshot;
