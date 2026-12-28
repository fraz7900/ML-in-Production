-- T-029 S5a (docs/lock-coupling-design.md, "Report FK"): reports.call_id references an immutable call_refs(id) that is written
-- with every call and never row-locked, so a report's foreign-key check no longer takes FOR KEY SHARE on the call row and so no
-- longer waits on a call's FOR UPDATE (a mint, an action, cleanRoom). The party check stays in the report route.
-- The lock on calls is taken first and at the strongest mode this file needs (the FK drop below takes ACCESS EXCLUSIVE on calls). A
-- weaker first lock (SHARE) made a call POST that held ROW SHARE from its live-call FOR UPDATE wait for it on its INSERT while this
-- migration then waited for that POST: 40P01 (F-T-029-2301). With ACCESS EXCLUSIVE queued first, a transaction that already holds
-- a lock on calls is granted its INSERT ahead of the queue, and a new one waits until COMMIT, so no insert is missed by the backfill
-- (F-T-029-2321).
LOCK TABLE calls IN ACCESS EXCLUSIVE MODE;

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
