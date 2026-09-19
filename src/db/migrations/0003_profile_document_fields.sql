-- Adds the three draftable/editable 職務経歴書 sections to profiles.
-- Plain ALTER TABLE suffices — nullable columns, no CHECK constraint, no rebuild needed.

ALTER TABLE profiles ADD COLUMN career_summary TEXT;
ALTER TABLE profiles ADD COLUMN skills_summary TEXT;
ALTER TABLE profiles ADD COLUMN self_pr TEXT;
