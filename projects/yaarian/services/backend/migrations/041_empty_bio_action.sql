-- T-055: staff may empty a bio, and the log takes the word for it, about an account (D-498). Both checks are written anew as
-- migration 037 has them, with the one word added. NOT VALID: no line that is there can break them, so none is read. A server
-- older than this file writes none of these lines; its staff command refuses a newer database.
ALTER TABLE staff_log
  DROP CONSTRAINT staff_log_action_check,
  ADD CONSTRAINT staff_log_action_check CHECK (action IN ('list', 'open_report', 'close_report', 'reopen_report', 'preserve',
    'suspend', 'ban', 'lift', 'close_account', 'invite', 'refused', 'empty_bio')) NOT VALID,
  DROP CONSTRAINT staff_log_ids_check,
  ADD CONSTRAINT staff_log_ids_check CHECK (CASE
    WHEN action IN ('suspend', 'ban', 'lift', 'close_account', 'empty_bio') THEN account_id IS NOT NULL AND report_id IS NULL
    WHEN action IN ('open_report', 'close_report', 'reopen_report', 'preserve') THEN account_id IS NULL AND report_id IS NOT NULL
    WHEN action = 'refused' THEN account_id IS NULL OR report_id IS NULL
    ELSE account_id IS NULL AND report_id IS NULL
  END) NOT VALID;
