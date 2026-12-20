-- A projection becomes confirmed only when its viewer returns a valid receipt (D-106).
ALTER TABLE friendships
  ADD COLUMN consent_confirmed_revision_a bigint CHECK (consent_confirmed_revision_a BETWEEN 1 AND 9007199254740991),
  ADD COLUMN consent_confirmed_revision_b bigint CHECK (consent_confirmed_revision_b BETWEEN 1 AND 9007199254740991),
  ADD COLUMN consent_confirmed_value_a smallint CHECK (consent_confirmed_value_a IN (0, 4, 5, 7)),
  ADD COLUMN consent_confirmed_value_b smallint CHECK (consent_confirmed_value_b IN (0, 4, 5, 7)),
  ADD COLUMN consent_generation_a bigint NOT NULL DEFAULT 0,
  ADD COLUMN consent_generation_b bigint NOT NULL DEFAULT 0,
  ADD COLUMN consent_write_stamp_a bigint NOT NULL DEFAULT 0,
  ADD COLUMN consent_write_stamp_b bigint NOT NULL DEFAULT 0,
  ADD CHECK ((consent_confirmed_revision_a IS NULL) = (consent_confirmed_value_a IS NULL)),
  ADD CHECK ((consent_confirmed_revision_b IS NULL) = (consent_confirmed_value_b IS NULL));

ALTER TABLE accounts
  ADD COLUMN call_settings_revision bigint NOT NULL DEFAULT 1
    CHECK (call_settings_revision BETWEEN 1 AND 9007199254740991);
