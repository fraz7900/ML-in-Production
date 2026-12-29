-- T-052 F1: the ground of the erasing job (e6-design revision 3a, sections 2, 3, 4, 6 and 9).
-- Stop the server for this migration (as for 040). Nothing is erased here.

-- 1. When an account became barred (suspended or banned). Already-barred accounts have no recorded start,
-- so they get the time of this migration (safe side: keeps the 48 h report window open from upgrade).
ALTER TABLE accounts ADD COLUMN barred_at timestamptz;
UPDATE accounts SET barred_at = clock_timestamp() WHERE status IN ('suspended', 'banned') AND barred_at IS NULL;

-- BEFORE row trigger assigning NEW only: adds no SQL lock and leaves the status notification of 005 intact.
-- Sets on active -> suspended|banned; keeps across suspended <-> banned and lift-to-closed (deleted while barred);
-- clears only when status becomes active.
CREATE FUNCTION set_account_barred_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IN ('suspended', 'banned') THEN
      NEW.barred_at := COALESCE(NEW.barred_at, clock_timestamp());
    ELSE
      NEW.barred_at := NULL;
    END IF;
  ELSIF OLD.status = 'active' AND NEW.status IN ('suspended', 'banned') THEN
    NEW.barred_at := clock_timestamp();
  ELSIF NEW.status = 'active' THEN
    NEW.barred_at := NULL;
  ELSE
    NEW.barred_at := OLD.barred_at;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER accounts_set_barred_at
  BEFORE INSERT OR UPDATE OF status, barred_at ON accounts
  FOR EACH ROW EXECUTE FUNCTION set_account_barred_at();

-- 2. The one stored line that decides both reporting cutoff and chat erasing (never moves back).
CREATE TABLE erase_line (
  id int PRIMARY KEY CHECK (id = 1),
  line timestamptz NOT NULL
);
INSERT INTO erase_line (id, line) VALUES (1, statement_timestamp() - interval '48 hours');

-- 3. Marks when a permanently ended friendship's chat has been erased.
ALTER TABLE friendships ADD COLUMN chat_erased_at timestamptz;

-- 4. Copy any report missing its message evidence, refuse to drop the FK if any lacks a copy, then drop the FK.
UPDATE reports SET evidence_text = messages.text, evidence_sent_at = messages.sent_at
  FROM messages
  WHERE messages.id = reports.message_id
    AND (reports.evidence_text IS NULL OR reports.evidence_sent_at IS NULL);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM reports
    WHERE message_id IS NOT NULL AND (evidence_text IS NULL OR evidence_sent_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'reports exist with message_id and no evidence copy';
  END IF;
END $$;

ALTER TABLE reports DROP CONSTRAINT reports_message_id_fkey;

-- 5. Indexes from e6-design section 9 (accounts.erased_at index waits for S2, which adds that column).
CREATE INDEX calls_friendship_id ON calls (friendship_id) WHERE friendship_id IS NOT NULL;
CREATE INDEX friendships_account_a ON friendships (account_a);
CREATE INDEX friendships_account_b ON friendships (account_b);
CREATE INDEX friendships_pending_chat_erase ON friendships (removed_at)
  WHERE removed_at IS NOT NULL AND chat_erased_at IS NULL;

-- 6. Statistics off for text, name and hash columns (e6-design section 4, 432) and the lower(handle) index.
ALTER TABLE messages ALTER COLUMN text SET STATISTICS 0;
ALTER TABLE accounts ALTER COLUMN handle SET STATISTICS 0;
ALTER TABLE accounts ALTER COLUMN bio SET STATISTICS 0;
ALTER TABLE accounts ALTER COLUMN install_hash SET STATISTICS 0;
ALTER TABLE reports ALTER COLUMN text SET STATISTICS 0;
ALTER TABLE reports ALTER COLUMN evidence_text SET STATISTICS 0;
ALTER TABLE reports ALTER COLUMN note SET STATISTICS 0;
ALTER TABLE reports ALTER COLUMN bio SET STATISTICS 0;
ALTER TABLE sessions ALTER COLUMN token_hash SET STATISTICS 0;
ALTER TABLE invitations ALTER COLUMN code_hash SET STATISTICS 0;
ALTER TABLE account_erasures ALTER COLUMN sign_in_hash SET STATISTICS 0;
ALTER TABLE calls ALTER COLUMN accept_session_digest SET STATISTICS 0;
ALTER INDEX accounts_handle ALTER COLUMN 1 SET STATISTICS 0;
