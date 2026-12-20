-- T-029 S0 (D-150): a dense, unique, never-reused integer per account. It is the key of the transaction-scoped
-- advisory locks A(x) = (0, lock_seq) and P(x, y) = (lo, hi), so keys are collision-free (docs/lock-coupling-design.md, section 3).
ALTER TABLE accounts ADD COLUMN lock_seq int GENERATED ALWAYS AS IDENTITY UNIQUE;
