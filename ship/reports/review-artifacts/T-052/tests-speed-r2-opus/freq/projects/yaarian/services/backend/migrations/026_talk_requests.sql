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
