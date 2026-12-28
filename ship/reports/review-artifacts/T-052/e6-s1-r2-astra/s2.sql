ALTER TABLE reports ADD COLUMN call_kind text, ADD COLUMN call_time timestamptz,
  ADD COLUMN call_answered boolean, ADD COLUMN call_caller text;
UPDATE reports r SET call_kind=c.kind, call_time=coalesce(c.accepted_at,c.created_at),
  call_answered=c.accepted_at IS NOT NULL, call_caller=c.caller
FROM calls c WHERE c.id=r.call_id;
ALTER TABLE reports ADD CHECK (
  num_nonnulls(call_kind,call_time,call_answered,call_caller)=0 OR
  (num_nonnulls(call_kind,call_time,call_answered,call_caller)=4 AND call_id IS NOT NULL AND call_caller IN (reporter,target)));
ALTER TABLE accounts ADD COLUMN used text NOT NULL DEFAULT 'no' CHECK (used IN ('no','answered','reached')),
  ADD COLUMN profile_erased_at timestamptz, ADD COLUMN erased_at timestamptz,
  ALTER COLUMN terms_version DROP NOT NULL,
  ADD CHECK ((terms_version IS NULL)=(profile_erased_at IS NOT NULL)),
  ADD CHECK (erased_at IS NULL OR profile_erased_at IS NOT NULL),
  ADD CHECK (profile_erased_at IS NULL OR (
    bio='' AND interests='{}' AND languages='{}' AND quiet_hours IS NULL
    AND client_version IS NULL AND email_confirmed_at IS NULL AND install_id IS NULL
    AND NOT declared_adult AND NOT receive_calls AND NOT practice_requests AND NOT profile_set
    AND age_assurance='declared' AND call_settings_revision=1));
CREATE INDEX accounts_pending_erase ON accounts (closed_at,id) WHERE erased_at IS NULL;
