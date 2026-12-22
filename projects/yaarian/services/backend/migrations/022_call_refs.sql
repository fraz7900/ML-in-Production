-- T-029 S5a (docs/lock-coupling-design.md, "Report FK"): reports.call_id references an immutable call_refs(id) that is written
-- with every call and never row-locked, so a report's foreign-key check no longer takes FOR KEY SHARE on the call row and so no
-- longer waits on a call's FOR UPDATE (a mint, an action, cleanRoom). The party check stays in the report route.
-- Concurrent call inserts are held off until COMMIT (SHARE conflicts with ROW EXCLUSIVE), so none is missed by the backfill.
LOCK TABLE calls IN SHARE MODE;

CREATE TABLE call_refs (id text PRIMARY KEY);
INSERT INTO call_refs (id) SELECT id FROM calls;

CREATE FUNCTION write_call_ref() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO call_refs (id) VALUES (NEW.id);
  RETURN NULL;
END;
$$;
CREATE TRIGGER calls_write_ref AFTER INSERT ON calls
  FOR EACH ROW EXECUTE FUNCTION write_call_ref();

ALTER TABLE reports DROP CONSTRAINT reports_call_id_fkey;
ALTER TABLE reports ADD CONSTRAINT reports_call_id_fkey FOREIGN KEY (call_id) REFERENCES call_refs(id);
