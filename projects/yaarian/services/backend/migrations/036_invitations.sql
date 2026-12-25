-- T-051 H10: the codes that let a new phone register. Only the hash of a code is kept, and nothing says who got one.
-- A used code is deleted, so that nothing leads from a code to an account. A code is withdrawn by moving expires_at to now.
CREATE TABLE invitations (
  code_hash text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
