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
