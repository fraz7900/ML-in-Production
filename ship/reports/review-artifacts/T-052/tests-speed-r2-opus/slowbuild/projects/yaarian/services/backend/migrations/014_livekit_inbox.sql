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
