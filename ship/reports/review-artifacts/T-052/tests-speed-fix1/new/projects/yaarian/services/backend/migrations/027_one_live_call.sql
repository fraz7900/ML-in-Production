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
