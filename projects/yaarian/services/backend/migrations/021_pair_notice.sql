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
