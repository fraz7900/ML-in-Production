-- Room generation (T-019.1a, join-check design section 3). A call's current room is identified by the nonce the
-- backend put in its metadata and the SID LiveKit assigned, never by the room name alone. Both are cleared when a
-- provisioning attempt is reserved and are set only by the backend's own settle step. A null SID reads as stale
-- (legacy calls and settles that did not learn the SID), so nothing is backfilled.
-- room_cleanup.stale_sid records the SID of a stale room a cleanup is bound to.
ALTER TABLE calls
  ADD COLUMN room_nonce text,
  ADD COLUMN room_sid text;
ALTER TABLE room_cleanup ADD COLUMN stale_sid text;
