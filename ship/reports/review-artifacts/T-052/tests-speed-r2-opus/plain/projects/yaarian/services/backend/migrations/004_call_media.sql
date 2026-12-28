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
