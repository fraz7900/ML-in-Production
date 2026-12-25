-- T-053 K1: what staff did with a report, and a log of staff acts that the database will not change.
-- The report columns are empty on every row that is there, and the check is added NOT VALID, so no row is read while the table
-- is held. An older server reads and writes none of them. The note goes when its report goes. Retention is not touched.
ALTER TABLE reports ADD COLUMN opened_at timestamptz;
ALTER TABLE reports ADD COLUMN closed_at timestamptz;
ALTER TABLE reports ADD COLUMN closed_by text;
ALTER TABLE reports ADD COLUMN outcome text;
ALTER TABLE reports ADD COLUMN note text;
ALTER TABLE reports ADD CONSTRAINT reports_result_check CHECK (
  (closed_at IS NULL) = (closed_by IS NULL) AND (closed_at IS NULL) = (outcome IS NULL)
  AND (closed_by IS NULL OR closed_by ~ '^s[0-9]{1,3}$')
  AND (outcome IS NULL OR outcome IN ('no_breach', 'cannot_tell', 'breach_no_action', 'breach_action', 'false_report', 'passed_on'))
  AND (note IS NULL OR (closed_at IS NOT NULL AND char_length(note) BETWEEN 1 AND 500))
  -- Closed was opened first. IS NOT NULL is said, because a comparison with nothing would pass a check.
  AND (closed_at IS NULL OR (opened_at IS NOT NULL AND opened_at <= closed_at))) NOT VALID;

-- No column takes free text. The ids are plain text with no foreign key, in the exact form the server makes: a line stays when
-- its account or report has gone, and holds nothing up. A line names a report or an account, never both: a report is deleted
-- after its retention time, and a line that said for good "this account was reported" (or who reported) would undo that, also
-- after a false report.
CREATE TABLE staff_log (
  n bigint PRIMARY KEY,
  at timestamptz NOT NULL,
  staff text NOT NULL CHECK (staff ~ '^s[0-9]{1,3}$'),
  action text NOT NULL CHECK (action IN ('list', 'open_report', 'close_report', 'reopen_report', 'preserve', 'suspend', 'ban',
    'lift', 'close_account', 'invite', 'refused')),
  account_id text CHECK (account_id ~ '^acct_[A-Za-z0-9_-]{24}$'),
  report_id text CHECK (report_id ~ '^rpt_[A-Za-z0-9_-]{24}$'),
  reason text CHECK (reason IS NULL OR (action IN ('suspend', 'ban')
    AND reason IN ('rules', 'review', 'harassment', 'spam', 'adults_only'))),
  suspended_until timestamptz CHECK (suspended_until IS NULL OR (action = 'suspend'
    AND suspended_until >= '2020-01-01T00:00:00Z' AND suspended_until < '10000-01-01T00:00:00Z')),
  CONSTRAINT staff_log_ids_check CHECK (CASE
    WHEN action IN ('suspend', 'ban', 'lift', 'close_account') THEN account_id IS NOT NULL AND report_id IS NULL
    WHEN action IN ('open_report', 'close_report', 'reopen_report', 'preserve') THEN account_id IS NULL AND report_id IS NOT NULL
    WHEN action = 'refused' THEN account_id IS NULL OR report_id IS NULL
    ELSE account_id IS NULL AND report_id IS NULL
  END)
);

-- The database gives every line its number and its time, whatever the statement says (COPY runs this too). A rolled back line
-- uses its number up, so a gap in n is normal and proves no removal.
CREATE SEQUENCE staff_log_n OWNED BY staff_log.n;
CREATE FUNCTION stamp_staff_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.n := nextval(format('%I.staff_log_n', TG_TABLE_SCHEMA)::regclass);
  NEW.at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER staff_log_stamp BEFORE INSERT ON staff_log FOR EACH ROW EXECUTE FUNCTION stamp_staff_log();

-- Refused for whoever sends it. The limit: the server applies this file with its own connection, so it owns the table, and
-- whoever holds that connection can take these triggers away.
CREATE FUNCTION refuse_staff_log_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the staff log cannot be changed';
END;
$$;
CREATE TRIGGER staff_log_no_change BEFORE UPDATE OR DELETE OR TRUNCATE ON staff_log
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_staff_log_change();
-- Also for a session that replays changes (session_replication_role = replica), which skips ordinary triggers.
ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_stamp;
ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_no_change;
