-- T-052 S2a: preserve a call report's four facts independently of the call.
-- Adding nullable columns and this check does not scan or rewrite reports. Existing rows start with all four null.
ALTER TABLE reports
  ADD COLUMN call_kind text,
  ADD COLUMN call_at timestamptz,
  ADD COLUMN call_answered boolean,
  ADD COLUMN call_caller text,
  ADD CONSTRAINT reports_call_facts_check CHECK (
    num_nonnulls(call_kind, call_at, call_answered, call_caller) = 0 OR (
      num_nonnulls(call_kind, call_at, call_answered, call_caller) = 4
      AND call_id IS NOT NULL AND call_kind IN ('friend', 'practice', 'open') AND call_caller IN (reporter, target)
    )
  ) NOT VALID;

-- This join may scan both tables. Only reports with a matching call get new row versions.
UPDATE reports r SET call_kind = c.kind, call_at = COALESCE(c.accepted_at, c.created_at),
  call_answered = c.accepted_at IS NOT NULL, call_caller = c.caller
FROM calls c WHERE r.call_id = c.id;

-- Validation reads all reports once under the lock already held by the first statement; it does not rewrite rows.
ALTER TABLE reports VALIDATE CONSTRAINT reports_call_facts_check;
