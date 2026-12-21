-- T-029 S2b-1 (docs/lock-coupling-design.md section 3 "Projection"): the ONE warm-up function every consumer uses (ring, VoIP,
-- push, authorize, the join check and mint through `warmUp`, the sweep). A friendship is warmed up when it is not removed and
-- either the server already persisted the edge (`warmed_up_at`, monotonic) or the predicate of `friendshipWarmedUp`
-- (@yaarian/shared) holds over the stored messages and `since`: each side has sent at least max(min_each, 1) messages, or
-- both have sent one and the friendship is at least min_age_hours old. So a lagging edge write never denies a ring or a push.
-- The thresholds are server configuration (WARMUP_MIN_MESSAGES_EACH, WARMUP_MIN_AGE_HOURS) and are passed by the caller.
CREATE FUNCTION friendship_warmed(p_friendship text, p_min_each integer, p_min_age_hours integer, p_now timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT f.removed_at IS NULL AND (f.warmed_up_at IS NOT NULL OR (
      SELECT least(c.sent_a, c.sent_b) >= greatest(p_min_each, 1)
        OR (least(c.sent_a, c.sent_b) >= 1 AND p_now - f.since >= p_min_age_hours * interval '1 hour')
      FROM (
        SELECT count(*) FILTER (WHERE m.sender = f.account_a) AS sent_a, count(*) FILTER (WHERE m.sender = f.account_b) AS sent_b
        FROM messages m WHERE m.friendship_id = f.id
      ) c
    ))
    FROM friendships f WHERE f.id = p_friendship
  ), false)
$$;
