-- Moves the consolidated ("まとめて表示") summary from a single
-- profiles.main_project_summary column to a per-project column, so every
-- project — past and spot included, not just the current main one — can have
-- its own saved, user-editable summary.
--
-- Nullable ADD COLUMN, so no table rebuild (unlike migration 0006, which had
-- to work around D1's always-on foreign keys).
ALTER TABLE projects ADD COLUMN consolidated_summary TEXT;

-- Carry over the summary the user already generated/edited for their current
-- main project so it isn't silently lost and regenerated.
UPDATE projects
SET consolidated_summary = (
  SELECT pr.main_project_summary FROM profiles pr WHERE pr.user_id = projects.user_id
)
WHERE kind = 'main'
  AND EXISTS (
    SELECT 1 FROM profiles pr
    WHERE pr.user_id = projects.user_id
      AND pr.main_project_summary IS NOT NULL
      AND trim(pr.main_project_summary) <> ''
  );

-- profiles.main_project_summary is left in place but is no longer read or
-- written; dropping it would need a full table rebuild for no real benefit.
