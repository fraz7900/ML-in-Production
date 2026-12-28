-- T-052 S2a: a report keeps its own copy of four facts about its call, so that the call can be erased.
-- Copied at the report, which holds also when the call is deleted while the report is under way. Written again when the
-- call goes: a ringing call can be accepted after its report, and a report without a copy (from before this file, or from
-- an older server) gets one then. While the call is there, staff are shown the call itself.

-- reports is locked first and calls second: replacing an account reads reports and then ends a call in one transaction.
-- The new columns are empty, so nothing is rewritten; the check reads every report once.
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
  );

-- The trigger finds the reports of a call by this.
CREATE INDEX reports_call_id ON reports (call_id) WHERE call_id IS NOT NULL;

CREATE FUNCTION keep_reported_call_facts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A report that names a call of other people stays as it is: the check would refuse the copy and so keep the call.
  UPDATE reports SET call_kind = OLD.kind, call_at = COALESCE(OLD.accepted_at, OLD.created_at),
    call_answered = OLD.accepted_at IS NOT NULL, call_caller = OLD.caller
  WHERE call_id = OLD.id AND OLD.caller IN (reporter, target);
  RETURN OLD;
END;
$$;
CREATE TRIGGER calls_keep_reported_facts BEFORE DELETE ON calls
  FOR EACH ROW EXECUTE FUNCTION keep_reported_call_facts();
