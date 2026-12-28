-- The constant default and nullable columns do not rewrite accounts. The checks scan existing rows.
ALTER TABLE accounts
  ADD COLUMN used text NOT NULL DEFAULT 'no' CHECK (used IN ('no', 'answered', 'reached')),
  ADD COLUMN profile_erased_at timestamptz,
  ADD COLUMN erased_at timestamptz,
  ALTER COLUMN terms_version DROP NOT NULL,
  ADD CONSTRAINT accounts_profile_erased_check CHECK (
    (terms_version IS NULL) = (profile_erased_at IS NOT NULL)
    AND (profile_erased_at IS NULL OR (
      install_id IS NULL AND client_version IS NULL AND email_confirmed_at IS NULL AND quiet_hours IS NULL
      AND interests = '{}' AND languages = '{}' AND bio = ''
      AND NOT declared_adult AND age_assurance = 'declared' AND NOT receive_calls
      AND NOT practice_requests AND call_settings_revision = 1 AND NOT profile_set
    ))
  ),
  ADD CONSTRAINT accounts_erased_check CHECK (erased_at IS NULL OR profile_erased_at IS NOT NULL);

-- Read accounts once to build the partial index; the heap is not rewritten.
CREATE INDEX accounts_pending_erasure ON accounts (closed_at, id) WHERE erased_at IS NULL;
