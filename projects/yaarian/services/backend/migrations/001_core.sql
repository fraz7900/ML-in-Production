CREATE TABLE accounts (
  id text PRIMARY KEY,
  install_id uuid UNIQUE,
  handle text NOT NULL,
  client_version text,
  terms_version date NOT NULL,
  declared_adult boolean NOT NULL,
  age_assurance text NOT NULL DEFAULT 'declared' CHECK (age_assurance IN ('declared','estimated','verified')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','banned')),
  interests text[] NOT NULL DEFAULT '{}',
  languages text[] NOT NULL DEFAULT '{en}',
  receive_calls boolean NOT NULL DEFAULT true,
  quiet_hours jsonb
);
CREATE UNIQUE INDEX accounts_handle ON accounts (lower(handle));
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id),
  expires_at timestamptz NOT NULL
);

CREATE TABLE blocks (
  blocker text NOT NULL REFERENCES accounts(id),
  target text NOT NULL REFERENCES accounts(id),
  PRIMARY KEY (blocker, target),
  CHECK (blocker <> target)
);
CREATE TABLE friend_requests (
  id text PRIMARY KEY,
  sender text NOT NULL REFERENCES accounts(id),
  recipient text NOT NULL REFERENCES accounts(id),
  intro_prompt_id text NOT NULL,
  intro_language text,
  intro_interest text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK (sender <> recipient)
);
CREATE UNIQUE INDEX pending_request_pair ON friend_requests (least(sender, recipient), greatest(sender, recipient))
  WHERE status = 'pending';
CREATE INDEX friend_requests_expiry ON friend_requests (expires_at) WHERE status = 'pending';

CREATE TABLE friendships (
  id text PRIMARY KEY,
  account_a text NOT NULL REFERENCES accounts(id),
  account_b text NOT NULL REFERENCES accounts(id),
  since timestamptz NOT NULL,
  warmed_up_at timestamptz,
  removed_at timestamptz,
  CHECK (account_a COLLATE "C" < account_b COLLATE "C")
);
CREATE UNIQUE INDEX active_friendship_pair ON friendships (account_a, account_b) WHERE removed_at IS NULL;
CREATE TABLE consents (
  friendship_id text NOT NULL REFERENCES friendships(id),
  account_id text NOT NULL REFERENCES accounts(id),
  PRIMARY KEY (friendship_id, account_id)
);
CREATE TABLE messages (
  id text PRIMARY KEY,
  friendship_id text NOT NULL REFERENCES friendships(id),
  sender text NOT NULL REFERENCES accounts(id),
  text text NOT NULL,
  sent_at timestamptz NOT NULL
);
CREATE INDEX messages_by_friendship ON messages (friendship_id, sent_at, id);

CREATE TABLE calls (
  id text PRIMARY KEY,
  friendship_id text NOT NULL REFERENCES friendships(id),
  caller text NOT NULL REFERENCES accounts(id),
  callee text NOT NULL REFERENCES accounts(id),
  state text NOT NULL DEFAULT 'ringing' CHECK (state IN ('ringing','accepted','declined','cancelled','ended','expired')),
  created_at timestamptz NOT NULL,
  ring_expires_at timestamptz NOT NULL,
  CHECK (caller <> callee)
);
CREATE UNIQUE INDEX active_call_pair ON calls (least(caller, callee), greatest(caller, callee))
  WHERE state IN ('ringing','accepted');
CREATE INDEX calls_expiry ON calls (ring_expires_at) WHERE state = 'ringing';
CREATE TABLE call_participants (
  call_id text NOT NULL REFERENCES calls(id),
  account_id text NOT NULL REFERENCES accounts(id),
  identity text NOT NULL UNIQUE,
  PRIMARY KEY (call_id, account_id)
);

CREATE TABLE reports (
  id text PRIMARY KEY,
  reporter text NOT NULL REFERENCES accounts(id),
  target text NOT NULL REFERENCES accounts(id),
  context text NOT NULL,
  category text NOT NULL,
  text text,
  message_id text REFERENCES messages(id),
  call_id text REFERENCES calls(id),
  created_at timestamptz NOT NULL,
  preserved boolean NOT NULL DEFAULT false,
  preserved_at timestamptz,
  retain_until timestamptz NOT NULL,
  CHECK (reporter <> target),
  CHECK (preserved = (preserved_at IS NOT NULL)),
  CHECK (NOT preserved OR retain_until >= preserved_at + interval '8760 hours')
);
CREATE INDEX reports_expiry ON reports (retain_until) WHERE NOT preserved;

CREATE FUNCTION protect_preserved_report() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.preserved AND (
    NOT NEW.preserved OR NEW.preserved_at IS DISTINCT FROM OLD.preserved_at OR NEW.retain_until < OLD.retain_until
  ) THEN
    RAISE EXCEPTION 'preserved report retention cannot be reduced';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER protect_preserved_report BEFORE UPDATE ON reports
  FOR EACH ROW EXECUTE FUNCTION protect_preserved_report();
