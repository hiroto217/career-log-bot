-- Lets a user exclude a specific entry from the generated career-history
-- document while keeping it visible in the web app's record list.
-- NOT NULL with a DEFAULT is fine for a plain ADD COLUMN in SQLite (no rebuild).

ALTER TABLE entries ADD COLUMN include_in_document INTEGER NOT NULL DEFAULT 1;
