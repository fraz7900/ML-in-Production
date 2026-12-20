-- T-028 slice 2: per-resource revision (docs/revision-design.md section 2, D-093).
-- Consent: per viewer (side a or b of a friendship) the last pair marked as served. The current revision is derived,
-- never stored: served revision if the current value equals the served value, else served revision + 1.
-- Value bits: mine = 1, mutual = 2, warmedUp = 4. Call settings: a plain per-account counter.
ALTER TABLE friendships
  ADD COLUMN consent_served_revision_a integer NOT NULL DEFAULT 1 CHECK (consent_served_revision_a >= 1),
  ADD COLUMN consent_served_revision_b integer NOT NULL DEFAULT 1 CHECK (consent_served_revision_b >= 1),
  ADD COLUMN consent_served_value_a smallint NOT NULL DEFAULT 0,
  ADD COLUMN consent_served_value_b smallint NOT NULL DEFAULT 0;

-- Every existing resource starts at revision 1 showing its side's current projection.
UPDATE friendships f SET
  consent_served_value_a =
    (CASE WHEN ca.account_id IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN ca.account_id IS NOT NULL AND cb.account_id IS NOT NULL THEN 2 ELSE 0 END)
    + (CASE WHEN f.warmed_up_at IS NOT NULL THEN 4 ELSE 0 END),
  consent_served_value_b =
    (CASE WHEN cb.account_id IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN ca.account_id IS NOT NULL AND cb.account_id IS NOT NULL THEN 2 ELSE 0 END)
    + (CASE WHEN f.warmed_up_at IS NOT NULL THEN 4 ELSE 0 END)
FROM friendships g
LEFT JOIN consents ca ON ca.friendship_id = g.id AND ca.account_id = g.account_a
LEFT JOIN consents cb ON cb.friendship_id = g.id AND cb.account_id = g.account_b
WHERE f.id = g.id;

ALTER TABLE accounts
  ADD COLUMN call_settings_revision integer NOT NULL DEFAULT 1 CHECK (call_settings_revision >= 1);
