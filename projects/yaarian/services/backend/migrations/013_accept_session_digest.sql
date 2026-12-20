-- T-014 Backend A (D-112; accept-marker-design.md Part A). A call-scoped, server-only digest of the login session that
-- won the accept. Never a client-visible value. Existing accepted calls keep NULL: their winner is unknown and is never
-- assigned by a retry or a read.
ALTER TABLE calls
  ADD COLUMN accept_session_digest text CHECK (accept_session_digest ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT accept_session_digest_only_while_accepted
    CHECK (accept_session_digest IS NULL OR state = 'accepted');

-- Every exit from accepted clears the digest in the database, so no alternate writer (end, block, expiry, duration,
-- operator SQL) can retain it.
CREATE FUNCTION clear_accept_session_digest() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.accept_session_digest := NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER calls_clear_accept_session_digest
  BEFORE UPDATE OF state ON calls
  FOR EACH ROW WHEN (OLD.state = 'accepted' AND NEW.state <> 'accepted')
  EXECUTE FUNCTION clear_accept_session_digest();
