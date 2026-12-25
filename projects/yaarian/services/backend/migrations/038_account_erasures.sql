-- T-052 E4: one row for each account that its person deleted: when it was asked, and by when its contents are erased.
-- NOTHING ERASES THEM YET. Until the erasing job (T-052 E6) runs, due_at is a promise that somebody must keep.
-- The hash of the sign-in that asked is kept for a day, so that a lost answer can be asked for again (the job empties
-- both columns afterwards; after their time they are not read). No name, no phone, no reason.
CREATE TABLE account_erasures (
  account_id text PRIMARY KEY REFERENCES accounts (id),
  asked_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  sign_in_hash text UNIQUE,
  sign_in_kept_until timestamptz,
  CHECK ((sign_in_hash IS NULL) = (sign_in_kept_until IS NULL))
);
