CREATE FUNCTION notify_session_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_notify('yaarian_session_revocation', 'session:' || OLD.token_hash);
  ELSIF NEW.token_hash <> OLD.token_hash OR NEW.account_id <> OLD.account_id OR NEW.expires_at <= clock_timestamp() THEN
    PERFORM pg_notify('yaarian_session_revocation', 'session:' || OLD.token_hash);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER notify_session_revocation AFTER DELETE OR UPDATE OF token_hash, account_id, expires_at ON sessions
  FOR EACH ROW EXECUTE FUNCTION notify_session_revocation();

CREATE FUNCTION notify_account_deactivation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('yaarian_session_revocation', 'account:' || NEW.id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER notify_account_deactivation AFTER UPDATE OF status ON accounts
  FOR EACH ROW WHEN (OLD.status = 'active' AND NEW.status <> 'active') EXECUTE FUNCTION notify_account_deactivation();
