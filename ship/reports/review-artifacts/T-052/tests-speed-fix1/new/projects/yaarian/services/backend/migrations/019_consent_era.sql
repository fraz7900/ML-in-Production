-- T-030 slice 5b (design #106 section 11 W4 "Restore (2043)"; D-180): the consent era the server serves.
-- One row. The durable authority is CONSENT_ERA in deployment configuration, which lives outside the database backup;
-- this row is only what the database last served. At startup a configured era above it runs the restore barrier and is
-- stored here, an equal one serves, a lower one refuses to start (consent/era.ts). A restore puts an older value back
-- in this row, which is exactly what makes the operator's higher CONSENT_ERA run the barrier. Era 1 is the W4 bootstrap.
CREATE TABLE consent_era (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  era bigint NOT NULL CHECK (era BETWEEN 1 AND 9007199254740991),
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO consent_era (era) VALUES (1);
