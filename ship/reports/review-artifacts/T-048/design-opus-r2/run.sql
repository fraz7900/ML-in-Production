\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA t048_opus_r2;
SET LOCAL search_path = t048_opus_r2;
\o /dev/null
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

ALTER TABLE accounts ADD COLUMN profile_set boolean NOT NULL DEFAULT false;

UPDATE accounts SET profile_set = true
WHERE install_id IS NULL OR interests <> '{}' OR languages <> '{en}';

CREATE FUNCTION prevent_preserved_report_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'preserved reports cannot be deleted';
END;
$$;

CREATE TRIGGER prevent_preserved_report_delete BEFORE DELETE ON reports
  FOR EACH ROW WHEN (OLD.preserved) EXECUTE FUNCTION prevent_preserved_report_delete();

ALTER TABLE calls
  ADD COLUMN accepted_at timestamptz,
  ADD COLUMN room_ready_at timestamptz,
  ADD COLUMN room_retry_at timestamptz NOT NULL DEFAULT clock_timestamp();
UPDATE calls SET accepted_at = created_at WHERE state = 'accepted';
CREATE INDEX accepted_calls_age ON calls (accepted_at) WHERE state = 'accepted';
CREATE INDEX accepted_calls_pending_media ON calls (accepted_at) WHERE state = 'accepted' AND room_ready_at IS NULL;

CREATE TABLE room_cleanup (
  call_id text PRIMARY KEY REFERENCES calls(id),
  attempts integer NOT NULL DEFAULT 0,
  retry_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  recheck_after timestamptz,
  confirmed boolean NOT NULL DEFAULT false
);
CREATE INDEX room_cleanup_due ON room_cleanup (retry_at);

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

CREATE TABLE room_provisioning (
  call_id text PRIMARY KEY REFERENCES calls(id),
  nonce text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('accept', 'repair')),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE calls ADD COLUMN room_provisioned_once boolean NOT NULL DEFAULT false;
UPDATE calls SET room_provisioned_once = true WHERE room_ready_at IS NOT NULL;

ALTER TABLE room_cleanup
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN alerted boolean NOT NULL DEFAULT false;

-- Carry forward pending cleanups without trusting the old single timed recheck.
INSERT INTO room_provisioning (call_id, nonce, kind)
  SELECT call_id, 'legacy:' || call_id, 'accept'
  FROM room_cleanup WHERE recheck_after IS NOT NULL;
ALTER TABLE room_cleanup DROP COLUMN recheck_after, DROP COLUMN confirmed;

ALTER TABLE calls ADD COLUMN latest_token_exp_at timestamptz;

-- Provisioning records are reconciled, never settled by a clock (T-016 fix pass 1, D-001).
-- sending:   CreateRoom reserved or sent; a restart leaves it here.
-- ambiguous: the outcome is unknown; stays until the room's nonce is seen or an operator releases it.
-- released:  an operator asserted that no CreateRoom for this nonce can still arrive.
-- Existing rows have unknown outcomes, so they become ambiguous (fail closed).
ALTER TABLE room_provisioning
  ADD COLUMN state text NOT NULL DEFAULT 'ambiguous' CHECK (state IN ('sending', 'ambiguous', 'released')),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN released_at timestamptz;
ALTER TABLE room_provisioning ALTER COLUMN state DROP DEFAULT;

-- Operator view: one row per call with a provisioning or cleanup record.
CREATE VIEW room_reconciliation AS
SELECT c.id AS call_id, c.state AS call_state, p.state AS provisioning_state, p.kind, p.nonce,
  p.started_at, p.updated_at, r.attempts, r.created_at AS cleanup_since, r.alerted,
  CASE WHEN r.call_id IS NULL THEN 'provisioning'
    WHEN p.call_id IS NULL THEN 'cleanup_pending'
    WHEN p.state = 'released' THEN 'cleanup_released'
    ELSE 'cleanup_awaiting_create' END AS status
FROM room_provisioning p
FULL JOIN room_cleanup r ON r.call_id = p.call_id
JOIN calls c ON c.id = COALESCE(p.call_id, r.call_id);

-- An accepted call whose provisioning stays uncertain raises the fixed-code room_cleanup_stuck alert once
-- per record, on the same thresholds as cleanup records (T-016 fix pass 2, F-T-016-12). Nothing settles a record.
ALTER TABLE room_provisioning
  ADD COLUMN attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN alerted boolean NOT NULL DEFAULT false;

-- Room generation (T-019.1a, join-check design section 3). A call's current room is identified by the nonce the
-- backend put in its metadata and the SID LiveKit assigned, never by the room name alone. Both are cleared when a
-- provisioning attempt is reserved and are set only by the backend's own settle step. A null SID reads as stale
-- (legacy calls and settles that did not learn the SID), so nothing is backfilled.
-- room_cleanup.stale_sid records the SID of a stale room a cleanup is bound to.
ALTER TABLE calls
  ADD COLUMN room_nonce text,
  ADD COLUMN room_sid text;
ALTER TABLE room_cleanup ADD COLUMN stale_sid text;

-- A projection becomes confirmed only when its viewer returns a valid receipt (D-106).
ALTER TABLE friendships
  ADD COLUMN consent_confirmed_revision_a bigint CHECK (consent_confirmed_revision_a BETWEEN 1 AND 9007199254740991),
  ADD COLUMN consent_confirmed_revision_b bigint CHECK (consent_confirmed_revision_b BETWEEN 1 AND 9007199254740991),
  ADD COLUMN consent_confirmed_value_a smallint CHECK (consent_confirmed_value_a IN (0, 4, 5, 7)),
  ADD COLUMN consent_confirmed_value_b smallint CHECK (consent_confirmed_value_b IN (0, 4, 5, 7)),
  ADD COLUMN consent_generation_a bigint NOT NULL DEFAULT 0,
  ADD COLUMN consent_generation_b bigint NOT NULL DEFAULT 0,
  ADD COLUMN consent_write_stamp_a bigint NOT NULL DEFAULT 0,
  ADD COLUMN consent_write_stamp_b bigint NOT NULL DEFAULT 0,
  ADD CHECK ((consent_confirmed_revision_a IS NULL) = (consent_confirmed_value_a IS NULL)),
  ADD CHECK ((consent_confirmed_revision_b IS NULL) = (consent_confirmed_value_b IS NULL));

ALTER TABLE accounts
  ADD COLUMN call_settings_revision bigint NOT NULL DEFAULT 1
    CHECK (call_settings_revision BETWEEN 1 AND 9007199254740991);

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

-- LiveKit webhook inbox (T-019.1c, join-check design section 1). One row per verified event id. The row keeps only
-- opaque targets (room name, room SID, participant identity and SID), the work kind and retry state; completion
-- drops the targets. Numbered 014 because open PR #91 (T-014 Backend A) uses 013.
CREATE TABLE livekit_inbox (
  event_id text PRIMARY KEY CHECK (event_id <> '' AND octet_length(event_id) <= 128),
  kind text NOT NULL CHECK (kind IN ('participant_joined', 'room_started')),
  event_created_at bigint NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'done')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  room_name text,
  room_sid text,
  identity text,
  participant_sid text,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  CONSTRAINT livekit_inbox_targets CHECK (
    (state = 'pending' AND room_name IS NOT NULL AND room_sid IS NOT NULL
      AND (kind <> 'participant_joined' OR (identity IS NOT NULL AND participant_sid IS NOT NULL)))
    OR (state = 'done' AND room_name IS NULL AND room_sid IS NULL AND identity IS NULL AND participant_sid IS NULL)
  )
);
CREATE INDEX livekit_inbox_pending ON livekit_inbox (received_at) WHERE state = 'pending';

-- Inbox work kinds and retry state (T-019.1d, join-check design sections 2 and 4.2). A pending row is either a
-- check still to be decided ('check') or a committed removal item for (room SID, identity, participant SID) that
-- still has to be carried out ('remove'). Numbered 015 because 013 (PR #91) and 014 (PR #98) are taken.
ALTER TABLE livekit_inbox
  ADD COLUMN work text NOT NULL DEFAULT 'check' CHECK (work IN ('check', 'remove')),
  ADD COLUMN retry_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN alerted boolean NOT NULL DEFAULT false;
CREATE INDEX livekit_inbox_retry ON livekit_inbox (retry_at) WHERE state = 'pending';

-- T-029 S0 (D-150): a dense, unique, never-reused integer per account. It is the key of the transaction-scoped
-- advisory locks A(x) = (0, lock_seq) and P(x, y) = (lo, hi), so keys are collision-free (docs/lock-coupling-design.md, section 3).
ALTER TABLE accounts ADD COLUMN lock_seq int GENERATED ALWAYS AS IDENTITY UNIQUE;

-- Inventory sweep cursor (T-019.1f, join-check design 4.5): the last in-scope room (in name order) a sweep pass finished,
-- so a pass resumes after it and a restart does not start the cycle over. At most one row; absent means start at the top.
-- Numbered 017 because 016 is taken by the open lock-sequence migration (T-029). A cursor is only a scheduling hint: it
-- settles nothing (D-001).
CREATE TABLE livekit_sweep_cursor (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_room text NOT NULL
);

-- T-030 slice 4 (design #106 section 11 W3; D-136, D-143): storage for the ordered consent write rule.
-- Per (immutable friendship, account) an owner row holds the viewer's own write counter, the change-only write stamp and
-- the D-106 confirmed value, revision and generation (backfilled from friendships; the legacy columns stay and v1 and v2
-- still read them until the slice 5 dual-write). Per (owner row, writer) a writer row holds that writer's highest
-- accepted sequence and the ownVersion its last OFF produced, and decided op ids are kept per writer until it is retired.
-- Writer and op values are random per-resource nonces with no device data (PROJECT.md privacy). Every counter is a safe
-- integer: a bigint capped at 2^53 - 1, the largest value the contract (z.int) and JSON can carry.
CREATE TABLE consent_owners (
  friendship_id text NOT NULL REFERENCES friendships(id),
  account_id text NOT NULL REFERENCES accounts(id),
  own_version bigint NOT NULL DEFAULT 0 CHECK (own_version BETWEEN 0 AND 9007199254740991),
  write_stamp bigint NOT NULL DEFAULT 0 CHECK (write_stamp BETWEEN 0 AND 9007199254740991),
  confirmed_revision bigint CHECK (confirmed_revision BETWEEN 1 AND 9007199254740991),
  confirmed_value smallint CHECK (confirmed_value IN (0, 4, 5, 7)),
  generation bigint NOT NULL DEFAULT 0 CHECK (generation BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (friendship_id, account_id),
  CHECK ((confirmed_revision IS NULL) = (confirmed_value IS NULL))
);

CREATE TABLE consent_writers (
  friendship_id text NOT NULL,
  account_id text NOT NULL,
  writer uuid NOT NULL,
  high bigint NOT NULL DEFAULT 0 CHECK (high BETWEEN 0 AND 9007199254740991),
  last_off bigint NOT NULL DEFAULT 0 CHECK (last_off BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (friendship_id, account_id, writer),
  FOREIGN KEY (friendship_id, account_id) REFERENCES consent_owners (friendship_id, account_id)
);

CREATE TABLE consent_ops (
  friendship_id text NOT NULL,
  account_id text NOT NULL,
  writer uuid NOT NULL,
  op uuid NOT NULL,
  PRIMARY KEY (friendship_id, account_id, writer, op),
  FOREIGN KEY (friendship_id, account_id, writer) REFERENCES consent_writers (friendship_id, account_id, writer)
    ON DELETE CASCADE
);

INSERT INTO consent_owners (friendship_id, account_id, write_stamp, confirmed_revision, confirmed_value, generation)
SELECT f.id, side.account_id, side.write_stamp, side.confirmed_revision, side.confirmed_value, side.generation
FROM friendships f
CROSS JOIN LATERAL (VALUES
  (f.account_a, f.consent_write_stamp_a, f.consent_confirmed_revision_a, f.consent_confirmed_value_a, f.consent_generation_a),
  (f.account_b, f.consent_write_stamp_b, f.consent_confirmed_revision_b, f.consent_confirmed_value_b, f.consent_generation_b)
) AS side (account_id, write_stamp, confirmed_revision, confirmed_value, generation)
ON CONFLICT DO NOTHING;

-- Precreate the owner rows with the friendship, so no request path needs ordering code of its own.
CREATE FUNCTION consent_owners_for_friendship() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO consent_owners (friendship_id, account_id) VALUES (NEW.id, NEW.account_a), (NEW.id, NEW.account_b)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER consent_owners_for_friendship AFTER INSERT ON friendships
  FOR EACH ROW EXECUTE FUNCTION consent_owners_for_friendship();

-- T-030 slice 5b (design #106 section 11 W4 "Restore (2043)"; D-180): the consent era the server serves.
-- One row. The durable authority is CONSENT_ERA in deployment configuration, which lives outside the database backup;
-- this row is only what the database last served. At startup a configured era above it runs the restore barrier and is
-- stored here, an equal one serves, a lower one refuses to start (consent/era.ts). A restore puts an older value back
-- in this row, which is exactly what makes the operator's higher CONSENT_ERA run the barrier. Era 1 is the W4 bootstrap.
CREATE TABLE consent_era (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  era bigint NOT NULL CHECK (era BETWEEN 1 AND 9007199254740991),
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO consent_era (era) VALUES (1);

-- T-029 S2b-1 (docs/lock-coupling-design.md section 3 "Projection"): the ONE warm-up function every consumer uses (ring, VoIP,
-- push, authorize, the join check and mint through `warmUp`, the sweep). A friendship is warmed up when it is not removed and
-- either the server already persisted the edge (`warmed_up_at`, monotonic) or the predicate of `friendshipWarmedUp`
-- (@yaarian/shared) holds over the stored messages and `since`: each side has sent at least max(min_each, 1) messages, or
-- both have sent one and the friendship is at least min_age_hours old. So a lagging edge write never denies a ring or a push.
-- The thresholds are server configuration (WARMUP_MIN_MESSAGES_EACH, WARMUP_MIN_AGE_HOURS) and are passed by the caller. They are
-- bigint and the age is compared as elapsed epoch seconds against hours * 3600 (numeric), so every configured safe integer
-- behaves as in `friendshipWarmedUp`: no int4 ceiling and no interval overflow (F-T-029-1401).
CREATE FUNCTION friendship_warmed(p_friendship text, p_min_each bigint, p_min_age_hours bigint, p_now timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT f.removed_at IS NULL AND (f.warmed_up_at IS NOT NULL OR (
      SELECT least(c.sent_a, c.sent_b) >= greatest(p_min_each, 1)
        OR (least(c.sent_a, c.sent_b) >= 1 AND extract(epoch FROM p_now - f.since) >= p_min_age_hours::numeric * 3600)
      FROM (
        SELECT count(*) FILTER (WHERE m.sender = f.account_a) AS sent_a, count(*) FILTER (WHERE m.sender = f.account_b) AS sent_b
        FROM messages m WHERE m.friendship_id = f.id
      ) c
    ))
    FROM friendships f WHERE f.id = p_friendship
  ), false)
$$;

-- T-029 S2b (docs/lock-coupling-design.md section 3 "Mutual rise: the notice job"). The job is the only producer of rises
-- of v3 writes. The pair's "generation pair" is the STAMP pair (consent_owners.write_stamp of side a, of side b): it changes
-- only on a real toggle, so F's OFF then ON raises a new pair even before any job runs. Never `generation` (it moves on confirm)
-- or `own_version` (it moves on a no-op write).
--  * pair_notice.announced_* : the stamp pair already announced. Written by the job and by a legacy ON (its in-request rise),
--    never by a v3 request, so a friend's write never touches a row the viewer's request reads.
--  * consent_owners.reply_seen_* : the stamp pair a write that returned mutual=true saw, on the writer's OWN owner row. The job
--    sends the friend hint and the consent.mutual push to a side only when its reply_seen differs from the current pair.
-- Every counter is a safe integer, as in 018.
CREATE TABLE pair_notice (
  friendship_id text PRIMARY KEY REFERENCES friendships(id),
  announced_a bigint NOT NULL DEFAULT 0 CHECK (announced_a BETWEEN 0 AND 9007199254740991),
  announced_b bigint NOT NULL DEFAULT 0 CHECK (announced_b BETWEEN 0 AND 9007199254740991)
);

ALTER TABLE consent_owners
  ADD COLUMN reply_seen_a bigint CHECK (reply_seen_a BETWEEN 0 AND 9007199254740991),
  ADD COLUMN reply_seen_b bigint CHECK (reply_seen_b BETWEEN 0 AND 9007199254740991),
  ADD CONSTRAINT consent_owners_reply_seen_pair CHECK ((reply_seen_a IS NULL) = (reply_seen_b IS NULL));

-- A pair that is mutual when this migration runs is already known to both sides: announce nothing again after the deploy.
INSERT INTO pair_notice (friendship_id, announced_a, announced_b)
SELECT f.id,
  CASE WHEN EXISTS (SELECT 1 FROM consents c WHERE c.friendship_id = f.id AND c.account_id = f.account_a)
    AND EXISTS (SELECT 1 FROM consents c WHERE c.friendship_id = f.id AND c.account_id = f.account_b)
    THEN coalesce((SELECT o.write_stamp FROM consent_owners o WHERE o.friendship_id = f.id AND o.account_id = f.account_a), 0) ELSE 0 END,
  CASE WHEN EXISTS (SELECT 1 FROM consents c WHERE c.friendship_id = f.id AND c.account_id = f.account_a)
    AND EXISTS (SELECT 1 FROM consents c WHERE c.friendship_id = f.id AND c.account_id = f.account_b)
    THEN coalesce((SELECT o.write_stamp FROM consent_owners o WHERE o.friendship_id = f.id AND o.account_id = f.account_b), 0) ELSE 0 END
FROM friendships f
ON CONFLICT DO NOTHING;

-- One row with every friendship, as consent_owners has, so no request path needs creation code of its own.
CREATE FUNCTION pair_notice_for_friendship() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO pair_notice (friendship_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER pair_notice_for_friendship AFTER INSERT ON friendships
  FOR EACH ROW EXECUTE FUNCTION pair_notice_for_friendship();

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

-- T-034 S1: when an account was created. Two statements on purpose: ADD COLUMN with a default would stamp every existing
-- account with the migration time. Existing accounts keep NULL, which means "unknown"; do not backfill. Never sent to a
-- client or logged.
ALTER TABLE accounts ADD COLUMN created_at timestamptz;
ALTER TABLE accounts ALTER COLUMN created_at SET DEFAULT now();

-- T-034 S1: indexes on the second column of each social pair.
-- blocks and friend_requests are not partial: discovery and the profile read look at blocks with no other condition, and
-- GET /v1/friend-requests lists every status. friendships is partial: the only lookup by account_b alone (the friend list)
-- reads rows with removed_at IS NULL.
CREATE INDEX blocks_by_target ON blocks (target);
CREATE INDEX friend_requests_by_sender ON friend_requests (sender);
CREATE INDEX friend_requests_by_recipient ON friend_requests (recipient);
CREATE INDEX friendships_by_account_b ON friendships (account_b) WHERE removed_at IS NULL;

-- T-036: a report about a chat message keeps a copy of that message, so the evidence does not depend on the message row.
-- The copy lives and goes with its report. It is never sent to a client or logged.
ALTER TABLE reports ADD COLUMN evidence_text text;
ALTER TABLE reports ADD COLUMN evidence_sent_at timestamptz;

-- Existing reports, preserved ones included. Retention columns are not touched.
UPDATE reports SET evidence_text = messages.text, evidence_sent_at = messages.sent_at
  FROM messages WHERE messages.id = reports.message_id;

ALTER TABLE reports ADD CONSTRAINT reports_evidence_check CHECK (
  (evidence_text IS NULL) = (evidence_sent_at IS NULL) AND (evidence_text IS NULL OR message_id IS NOT NULL)
);

-- T-041 S2 (tasks/T-041.md, practice calls design sections 2.1, 2.2, 2.4): the tables for calls between two people who are not
-- friends. Tables only: no route writes them yet, and the two switches start off. No column holds a handle, a message or free text.
--
-- The lock on calls is taken first and at the strongest mode this file needs (see 022_call_refs.sql, F-T-029-2301). The new
-- foreign keys to accounts are locked after it, so a transaction that wrote an account and then reads calls can deadlock with
-- this file. Postgres ends one side; if it is this one, the loader records nothing and the next start applies the file.
LOCK TABLE calls IN ACCESS EXCLUSIVE MODE;

CREATE TABLE talk_requests (
  id text PRIMARY KEY CONSTRAINT talk_requests_id_shape CHECK (id ~ '^treq_[A-Za-z0-9_-]{22,64}$'),
  kind text NOT NULL CONSTRAINT talk_requests_kind_check CHECK (kind IN ('practice','open')),
  requester text NOT NULL REFERENCES accounts(id)
    CONSTRAINT talk_requests_requester_shape CHECK (requester ~ '^acct_[A-Za-z0-9_-]{22,64}$'),
  recipient text NOT NULL REFERENCES accounts(id)
    CONSTRAINT talk_requests_recipient_shape CHECK (recipient ~ '^acct_[A-Za-z0-9_-]{22,64}$'),
  language text NOT NULL CONSTRAINT talk_requests_language_shape CHECK (language ~ '^[a-z]{2,3}$'),
  -- The fixed prompts of the contract (TALK_PROMPTS). A new prompt needs a migration.
  prompt_id text NOT NULL CONSTRAINT talk_requests_prompt_known
    CHECK (prompt_id IN ('practice_together','practice_beginner','practice_short')),
  -- The stored cause. 'cancelled' is only the asker's own act; a client sees every later word as 'closed' (F-T-041-27).
  status text NOT NULL DEFAULT 'pending' CONSTRAINT talk_requests_status_check CHECK (status IN (
    'pending','accepted','cancelled','declined','expired','withdrawn_call','withdrawn_block','withdrawn_staff','withdrawn_switch')),
  -- A version 4 UUID, lower-case only so one key has one spelling: the server writes and looks up lower(key).
  idempotency_key text NOT NULL CONSTRAINT talk_requests_key_shape CHECK (
    idempotency_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  closed_at timestamptz,
  CONSTRAINT talk_requests_parties_check CHECK (requester <> recipient),
  -- MAX_TALK_REQUEST_TTL_SECONDS
  CONSTRAINT talk_requests_window_check CHECK (expires_at > created_at AND expires_at - created_at <= interval '5 minutes'),
  CONSTRAINT talk_requests_closed_check CHECK ((status = 'pending') = (closed_at IS NULL)),
  CONSTRAINT talk_requests_closed_after_created_check CHECK (closed_at >= created_at),
  CONSTRAINT talk_requests_accept_in_time_check CHECK (status <> 'accepted' OR closed_at < expires_at),
  CONSTRAINT talk_requests_requester_key_key UNIQUE (requester, idempotency_key),
  -- The target of the key that binds a call to its accepted request.
  CONSTRAINT talk_requests_call_binding_key UNIQUE (id, kind, requester, recipient, status)
);
CREATE UNIQUE INDEX pending_talk_request_pair ON talk_requests (least(requester, recipient), greatest(requester, recipient))
  WHERE status = 'pending';
CREATE INDEX talk_requests_expiry ON talk_requests (expires_at) WHERE status = 'pending';

-- A request changes once: from pending, only status and closed_at, and it is expired AT expires_at (F-T-041-24).
-- A stored generated column added to this table later is NULL in NEW inside a BEFORE trigger, so the guard would then refuse every close.
CREATE FUNCTION guard_talk_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending'
    OR (to_jsonb(NEW) - '{status,closed_at}'::text[]) IS DISTINCT FROM (to_jsonb(OLD) - '{status,closed_at}'::text[])
    OR (NEW.status = 'accepted' AND NEW.closed_at >= OLD.expires_at) THEN
    RAISE EXCEPTION 'talk request cannot change this way'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'talk_requests_guard';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER talk_requests_guard BEFORE UPDATE ON talk_requests
  FOR EACH ROW EXECUTE FUNCTION guard_talk_request();

CREATE TABLE call_kind_switches (
  kind text PRIMARY KEY CONSTRAINT call_kind_switches_kind_check CHECK (kind IN ('practice','open')),
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO call_kind_switches (kind) VALUES ('practice'), ('open');

CREATE TABLE call_kind_restrictions (
  account_id text NOT NULL REFERENCES accounts(id)
    CONSTRAINT call_kind_restrictions_account_id_shape CHECK (account_id ~ '^acct_[A-Za-z0-9_-]{22,64}$'),
  kind text NOT NULL CONSTRAINT call_kind_restrictions_kind_check CHECK (kind IN ('practice','open')),
  restricted_until timestamptz, -- NULL: until staff clear it
  PRIMARY KEY (account_id, kind)
);

-- References call_refs, not calls, so that writing attendance never locks a call row (022_call_refs.sql).
CREATE TABLE call_attendance (
  call_id text NOT NULL REFERENCES call_refs(id)
    CONSTRAINT call_attendance_call_id_shape CHECK (call_id ~ '^call_[A-Za-z0-9_-]{22,64}$'),
  account_id text NOT NULL REFERENCES accounts(id)
    CONSTRAINT call_attendance_account_id_shape CHECK (account_id ~ '^acct_[A-Za-z0-9_-]{22,64}$'),
  room_sid text NOT NULL CONSTRAINT call_attendance_room_sid_shape CHECK (room_sid ~ '^RM_[A-Za-z0-9_-]{1,253}$'),
  participant_sid text NOT NULL
    CONSTRAINT call_attendance_participant_sid_shape CHECK (participant_sid ~ '^PA_[A-Za-z0-9_-]{1,253}$'),
  joined_at timestamptz NOT NULL,
  left_at timestamptz,
  left_source text CONSTRAINT call_attendance_left_source_check CHECK (left_source IN ('event','reconciled','unknown')),
  PRIMARY KEY (call_id, participant_sid),
  CONSTRAINT call_attendance_left_pair_check CHECK ((left_at IS NULL) = (left_source IS NULL)),
  CONSTRAINT call_attendance_left_order_check CHECK (left_at >= joined_at)
);
CREATE INDEX call_attendance_by_account ON call_attendance (account_id, joined_at);
CREATE INDEX call_attendance_open ON call_attendance (call_id) WHERE left_at IS NULL;

-- Existing calls become friend calls. ended_at and end_kind stay NULL for calls that ended before this file: the time is
-- not known. A server that knows nothing about kind writes friend calls as before.
ALTER TABLE calls
  ADD COLUMN kind text NOT NULL DEFAULT 'friend' CONSTRAINT calls_kind_check CHECK (kind IN ('friend','practice','open')),
  ADD COLUMN talk_request_id text CONSTRAINT calls_talk_request_id_key UNIQUE,
  -- NULL for a friend call, so the binding key below is checked for the other kinds only.
  ADD COLUMN talk_request_expected_status text
    GENERATED ALWAYS AS (CASE WHEN kind = 'friend' THEN NULL ELSE 'accepted' END) STORED,
  ADD COLUMN planned_end_at timestamptz,
  ADD COLUMN ended_at timestamptz,
  ADD COLUMN end_kind text CONSTRAINT calls_end_kind_check
    CHECK (end_kind IN ('hangup','time_up','blocked','lost','staff','legacy')),
  ALTER COLUMN friendship_id DROP NOT NULL,
  ALTER COLUMN ring_expires_at DROP NOT NULL,
  ADD CONSTRAINT calls_friendship_kind_check CHECK ((kind = 'friend') = (friendship_id IS NOT NULL)),
  ADD CONSTRAINT calls_talk_request_kind_check CHECK ((kind = 'friend') = (talk_request_id IS NULL)),
  ADD CONSTRAINT calls_ring_time_kind_check CHECK ((kind = 'friend') = (ring_expires_at IS NOT NULL)),
  -- A call that is not a friend call never rings: it starts accepted and can only end.
  ADD CONSTRAINT calls_talk_stage_check CHECK (
    kind = 'friend' OR (state IN ('accepted','ended') AND accepted_at IS NOT NULL AND planned_end_at IS NOT NULL)),
  ADD CONSTRAINT calls_talk_session_check CHECK (
    kind = 'friend' OR state <> 'accepted' OR accept_session_digest IS NOT NULL),
  ADD CONSTRAINT calls_planned_end_kind_check CHECK (kind <> 'friend' OR planned_end_at IS NULL),
  -- MAX_PRACTICE_CALL_MINUTES
  ADD CONSTRAINT calls_planned_end_window_check CHECK (
    planned_end_at > created_at AND planned_end_at - created_at <= interval '60 minutes'),
  ADD CONSTRAINT calls_end_only_when_ended_check CHECK (state = 'ended' OR (ended_at IS NULL AND end_kind IS NULL)),
  ADD CONSTRAINT calls_end_pair_check CHECK ((ended_at IS NULL) = (end_kind IS NULL)),
  -- Friend calls may end without them: rows from before this file, and writers that do not know the columns.
  ADD CONSTRAINT calls_talk_end_check CHECK (
    kind = 'friend' OR state <> 'ended' OR (ended_at IS NOT NULL AND end_kind IS NOT NULL)),
  ADD CONSTRAINT calls_id_kind_key UNIQUE (id, kind),
  ADD CONSTRAINT calls_talk_request_binding_fkey
    FOREIGN KEY (talk_request_id, kind, caller, callee, talk_request_expected_status)
    REFERENCES talk_requests (id, kind, requester, recipient, status);

-- T-041 S3a (D-292): at most one live (ringing or accepted) call per person, enforced by an exclusion constraint on calls.
-- Also enforces F-T-041-382: non-friend call id, room_sid, and room_nonce must match the shapes the server produces today.
--
-- Takes ACCESS EXCLUSIVE on calls first, ends duplicate live calls (keeping accepted before ringing, then newest),
-- queues room_cleanup for each ended/expired loser, then adds the constraint and shape checks.
LOCK TABLE calls IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE c record; kept text[] := '{}';
BEGIN
  FOR c IN SELECT id, caller, callee, state FROM calls WHERE state IN ('ringing','accepted')
           ORDER BY (state = 'accepted') DESC, COALESCE(accepted_at, created_at) DESC, id LOOP
    IF c.caller = ANY(kept) OR c.callee = ANY(kept) THEN
      UPDATE calls SET state = CASE c.state WHEN 'accepted' THEN 'ended' ELSE 'expired' END,
        ended_at = CASE c.state WHEN 'accepted' THEN clock_timestamp() END,
        end_kind = CASE c.state WHEN 'accepted' THEN 'legacy' END
        WHERE id = c.id AND state = c.state;
      INSERT INTO room_cleanup (call_id) VALUES (c.id)
        ON CONFLICT (call_id) DO UPDATE SET retry_at = clock_timestamp(), stale_sid = NULL;
    ELSE kept := kept || ARRAY[c.caller, c.callee];
    END IF;
  END LOOP;
END $$;

ALTER TABLE calls ADD CONSTRAINT calls_one_live_per_person EXCLUDE USING gist (int8multirange(
    int8range(hashtextextended(caller, 0), hashtextextended(caller, 0), '[]'),
    int8range(hashtextextended(callee, 0), hashtextextended(callee, 0), '[]')) WITH &&)
  WHERE (state IN ('ringing','accepted'));

-- F-T-041-382: non-friend call identifiers match the exact shapes minted by newOpaqueId("call") (src/calls/routes.ts:453),
-- newOpaqueId("room") (src/rooms/media.ts:165), and LiveKit roomReply.sid (src/rooms/media.ts:20,115; cf. 026 call_attendance).
-- Friend rows are not checked.
ALTER TABLE calls
  ADD CONSTRAINT calls_talk_id_shape CHECK (kind = 'friend' OR id ~ '^call_[A-Za-z0-9_-]{22,64}$'),
  ADD CONSTRAINT calls_talk_room_sid_shape CHECK (kind = 'friend' OR room_sid IS NULL OR room_sid ~ '^RM_[A-Za-z0-9_-]{1,253}$'),
  ADD CONSTRAINT calls_talk_room_nonce_shape CHECK (kind = 'friend' OR room_nonce IS NULL OR room_nonce ~ '^room_[A-Za-z0-9_-]{22,64}$');

-- T-041 S4a (D-252): when this person's email was confirmed. A time, never an address; never sent to anybody and never
-- logged. No server code writes it before the email task. While it is NULL for either person, every practice call is
-- refused. No default and no backfill: NULL means "not confirmed".
ALTER TABLE accounts ADD COLUMN email_confirmed_at timestamptz;

-- T-048: the id of the installed app is kept only as a hash. Locks accounts first, then sessions (the last statement).
ALTER TABLE accounts ADD COLUMN install_hash text;
-- The same value as the server's SHA-256 of the lower-case id: the uuid type prints lower case.
UPDATE accounts SET install_hash = encode(sha256(convert_to(install_id::text, 'UTF8')), 'hex')
  WHERE install_id IS NOT NULL;
-- No table rewrite here, or in any migration of a table that snapshot() in db.ts reads: a rewrite (ALTER COLUMN ...
-- TYPE) is not MVCC-safe, so a running server can find no account and answer 401 (F-T-048-31). ANALYZE takes the old
-- ids out of the planner statistics. Old row versions keep them until VACUUM, which cannot run here (README).
UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL;
ANALYZE accounts;
-- A plain id is never stored again, by any statement, also with triggers off.
ALTER TABLE accounts ADD CONSTRAINT accounts_no_install_id CHECK (install_id IS NULL);

-- A rolled-back server still writes install_id: it is hashed before the row is stored or checked for a conflict.
CREATE FUNCTION hash_install_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.install_hash := encode(sha256(convert_to(NEW.install_id::text, 'UTF8')), 'hex');
  NEW.install_id := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hash_install_id BEFORE INSERT ON accounts
  FOR EACH ROW WHEN (NEW.install_id IS NOT NULL) EXECUTE FUNCTION hash_install_id();
-- Partial on purpose: changing a column of a full unique index takes the row lock that stops every referring insert.
CREATE UNIQUE INDEX accounts_install_hash ON accounts (install_hash) WHERE install_hash IS NOT NULL;

-- Accounts made one after the other on one phone form a line, with at most one that is not closed.
ALTER TABLE accounts ADD COLUMN line_id uuid;
CREATE UNIQUE INDEX accounts_living_line ON accounts (line_id) WHERE status <> 'closed';
CREATE INDEX accounts_by_line ON accounts (line_id) WHERE line_id IS NOT NULL;

ALTER TABLE accounts ADD COLUMN closed_at timestamptz;
ALTER TABLE accounts DROP CONSTRAINT accounts_status_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_status_check CHECK (status IN ('active','suspended','banned','closed'));
ALTER TABLE accounts ADD CONSTRAINT accounts_closed_check CHECK (
  (status = 'closed') = (closed_at IS NOT NULL)
  AND (status <> 'closed' OR (line_id IS NOT NULL AND install_hash IS NULL AND install_id IS NULL)));

CREATE INDEX sessions_by_account ON sessions (account_id);

\o
-- T-048 design revision 2, second check. Runs after the real migrations 001-029, all in ONE transaction that is rolled
-- back (own schema, no advisory key, no NOTIFY leaves the transaction).
CREATE FUNCTION acct(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'acct_' || rpad(n, 24, 'x') $$;
CREATE FUNCTION seed(n text, line uuid DEFAULT NULL, made timestamptz DEFAULT now()) RETURNS void LANGUAGE sql AS $$
  INSERT INTO accounts (id, handle, client_version, terms_version, declared_adult, profile_set, line_id, created_at)
    VALUES (acct(n), n, '1.0.0', '2026-12-18', true, true, line, made);
  INSERT INTO sessions VALUES ('tok_' || n, acct(n), now() + interval '365 days');
$$;
-- main's discovery condition (profiles.ts:71-77), without filters and cursor
CREATE FUNCTION sees(me text) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(handle, ' ' ORDER BY handle) FROM accounts
  WHERE id <> acct(me) AND status = 'active' AND declared_adult AND profile_set
    AND NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker = acct(me) AND target = accounts.id)
      OR (blocker = accounts.id AND target = acct(me)))
$$;
-- 4.2: X (the row) has blocked a closed account of the viewer's line, and the two are not connected
CREATE FUNCTION line_blocked(s text, x text) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM blocks b JOIN accounts c ON c.id = b.target JOIN accounts me ON me.id = acct(s)
    WHERE b.blocker = acct(x) AND c.status = 'closed' AND c.line_id = me.line_id)
$$;
-- 3.4 steps 7 and 9 for an account that has a profile
CREATE FUNCTION replace_as(o text, n text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE l uuid;
BEGIN
  DELETE FROM sessions WHERE account_id = acct(o);
  UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL,
    line_id = COALESCE(line_id, gen_random_uuid()) WHERE id = acct(o) RETURNING line_id INTO l;
  PERFORM seed(n, l);
  INSERT INTO blocks SELECT blocker, acct(n) FROM blocks WHERE target = acct(o);
  INSERT INTO blocks SELECT acct(n), target FROM blocks WHERE blocker = acct(o);
END $$;

\echo == P1 copied blocks: harasser X, his second account Y on another phone, victim V who blocked X, strangers
SELECT seed('v_old'), seed('x'), seed('y'), seed('stranger_a'), seed('stranger_b'), seed('older_blocker');
INSERT INTO blocks VALUES (acct('v_old'), acct('x')), (acct('older_blocker'), acct('x'));
SELECT sees('x') AS x_before, sees('y') AS y_before;
SELECT replace_as('v_old', 'v_new');
SELECT seed('stranger_new');
SELECT sees('x') AS x_after, sees('y') AS y_after;
\echo -- in Y's list, not in X's, after the closing (before it: older_blocker and v_old)
SELECT handle AS singled_out FROM accounts WHERE status = 'active' AND handle = ANY(string_to_array(sees('y'), ' '))
  AND NOT handle = ANY(string_to_array(sees('x'), ' ')) AND handle <> 'x' ORDER BY 1;

\echo == P2 late block, then the closed account is deleted after 30 days (D-350)
SELECT seed('h_old'), seed('w');
SELECT replace_as('h_old', 'h_new');
INSERT INTO blocks VALUES (acct('w'), acct('h_old'));
SELECT line_blocked('h_new', 'w') AS blocked_before_deletion;
SAVEPOINT plain_delete;
\set ON_ERROR_STOP off
DELETE FROM accounts WHERE id = acct('h_old');
ROLLBACK TO SAVEPOINT plain_delete;
\set ON_ERROR_STOP on
DELETE FROM blocks WHERE blocker = acct('h_old') OR target = acct('h_old');
DELETE FROM accounts WHERE id = acct('h_old');
SELECT line_blocked('h_new', 'w') AS blocked_after_deletion;

\echo == P3 S3a without S3b: the reply to a registration was lost, the person tries again with the same handle
INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult)
  VALUES (acct('lost'), repeat('a', 64), 'my_handle', '1.0.0', '2026-12-18', true);
UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL, line_id = gen_random_uuid()
  WHERE id = acct('lost');
INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult)
  VALUES (acct('retry'), repeat('a', 64), 'my_handle', '1.0.0', '2026-12-18', true) ON CONFLICT DO NOTHING RETURNING id;

\echo == P4 the pending request of a third person to a closed account: what POST .../actions cancel checks (friends.ts:210-213)
SELECT seed('asker'), seed('t_old');
INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, created_at, expires_at)
  VALUES ('freq_p4', acct('asker'), acct('t_old'), 'hi_connect', now(), now() + interval '14 days');
SELECT replace_as('t_old', 't_new');
SELECT r.status, a.status AS recipient_status, a.status <> 'active' AS cancel_answers_404
  FROM friend_requests r JOIN accounts a ON a.id = r.recipient WHERE r.id = 'freq_p4';

ROLLBACK;
SELECT count(*) AS my_schema_left FROM pg_namespace WHERE nspname = 't048_opus_r2';
