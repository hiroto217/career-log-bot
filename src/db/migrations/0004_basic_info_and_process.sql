-- Adds free-text basic-info fields to profiles and a per-entry process
-- (担当工程) field. Plain ALTER TABLE suffices — nullable columns, no CHECK
-- constraint, no rebuild needed.

ALTER TABLE profiles ADD COLUMN education TEXT;
ALTER TABLE profiles ADD COLUMN certifications TEXT;
ALTER TABLE profiles ADD COLUMN company_name TEXT;
ALTER TABLE entries ADD COLUMN process TEXT;
