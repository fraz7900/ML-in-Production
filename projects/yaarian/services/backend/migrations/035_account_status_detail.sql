-- T-053 S1b: until when a suspension lasts and why, in broad words. Both may be empty: a row from before has neither.
-- Two empty columns rewrite no table, and a check added NOT VALID reads no row: accounts is held for a moment only. Every
-- row that is there now has both empty, so there is nothing to validate. An older server reads and writes neither.
ALTER TABLE accounts ADD COLUMN suspended_until timestamptz;
ALTER TABLE accounts ADD COLUMN status_reason text;
ALTER TABLE accounts ADD CONSTRAINT accounts_status_detail_check CHECK (
  (status_reason IS NULL OR status_reason IN ('rules', 'review', 'harassment', 'spam', 'adults_only'))
  AND (status IN ('suspended', 'banned') OR (suspended_until IS NULL AND status_reason IS NULL))
  AND (suspended_until IS NULL OR (status = 'suspended' AND isfinite(suspended_until)))) NOT VALID;
