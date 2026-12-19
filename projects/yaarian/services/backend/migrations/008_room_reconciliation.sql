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
