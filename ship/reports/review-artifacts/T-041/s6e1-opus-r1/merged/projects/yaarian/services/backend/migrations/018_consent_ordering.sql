-- T-030 slice 4 (design #106 section 11 W3; D-136, D-143): storage for the ordered consent write rule.
-- Per (immutable friendship, account) an owner row holds the viewer's own write counter, the change-only write stamp and
-- the D-106 confirmed value, revision and generation (backfilled from friendships; the legacy columns stay and v1 and v2
-- still read them until the slice 5 dual-write). Per (owner row, writer) a writer row holds that writer's highest
-- accepted sequence and the ownVersion its last OFF produced, and decided op ids are kept per writer until it is retired.
-- Writer and op values are random per-resource nonces with no device data (PROJECT.md privacy). Every counter is a safe
-- integer: a bigint capped at 2^53 - 1, the largest value the contract (z.int) and JSON can carry.
CREATE TABLE consent_owners (
  friendship_id text NOT NULL REFERENCES friendships(id),
  account_id text NOT NULL REFERENCES accounts(id),
  own_version bigint NOT NULL DEFAULT 0 CHECK (own_version BETWEEN 0 AND 9007199254740991),
  write_stamp bigint NOT NULL DEFAULT 0 CHECK (write_stamp BETWEEN 0 AND 9007199254740991),
  confirmed_revision bigint CHECK (confirmed_revision BETWEEN 1 AND 9007199254740991),
  confirmed_value smallint CHECK (confirmed_value IN (0, 4, 5, 7)),
  generation bigint NOT NULL DEFAULT 0 CHECK (generation BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (friendship_id, account_id),
  CHECK ((confirmed_revision IS NULL) = (confirmed_value IS NULL))
);

CREATE TABLE consent_writers (
  friendship_id text NOT NULL,
  account_id text NOT NULL,
  writer uuid NOT NULL,
  high bigint NOT NULL DEFAULT 0 CHECK (high BETWEEN 0 AND 9007199254740991),
  last_off bigint NOT NULL DEFAULT 0 CHECK (last_off BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (friendship_id, account_id, writer),
  FOREIGN KEY (friendship_id, account_id) REFERENCES consent_owners (friendship_id, account_id)
);

CREATE TABLE consent_ops (
  friendship_id text NOT NULL,
  account_id text NOT NULL,
  writer uuid NOT NULL,
  op uuid NOT NULL,
  PRIMARY KEY (friendship_id, account_id, writer, op),
  FOREIGN KEY (friendship_id, account_id, writer) REFERENCES consent_writers (friendship_id, account_id, writer)
    ON DELETE CASCADE
);

INSERT INTO consent_owners (friendship_id, account_id, write_stamp, confirmed_revision, confirmed_value, generation)
SELECT f.id, side.account_id, side.write_stamp, side.confirmed_revision, side.confirmed_value, side.generation
FROM friendships f
CROSS JOIN LATERAL (VALUES
  (f.account_a, f.consent_write_stamp_a, f.consent_confirmed_revision_a, f.consent_confirmed_value_a, f.consent_generation_a),
  (f.account_b, f.consent_write_stamp_b, f.consent_confirmed_revision_b, f.consent_confirmed_value_b, f.consent_generation_b)
) AS side (account_id, write_stamp, confirmed_revision, confirmed_value, generation)
ON CONFLICT DO NOTHING;

-- Precreate the owner rows with the friendship, so no request path needs ordering code of its own.
CREATE FUNCTION consent_owners_for_friendship() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO consent_owners (friendship_id, account_id) VALUES (NEW.id, NEW.account_a), (NEW.id, NEW.account_b)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER consent_owners_for_friendship AFTER INSERT ON friendships
  FOR EACH ROW EXECUTE FUNCTION consent_owners_for_friendship();
