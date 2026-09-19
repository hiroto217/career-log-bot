-- Saved, user-editable summary of the current main project's work, used by
-- the "まとめて表示" document-generation toggle instead of calling AI fresh
-- on every download (matches career_summary/skills_summary's existing
-- draft-then-save-then-reuse pattern). Nullable ADD COLUMN — no rebuild
-- needed (no CHECK constraint change, and profiles isn't a heavily-referenced
-- FK target the way projects was in migration 0006).
ALTER TABLE profiles ADD COLUMN main_project_summary TEXT;
