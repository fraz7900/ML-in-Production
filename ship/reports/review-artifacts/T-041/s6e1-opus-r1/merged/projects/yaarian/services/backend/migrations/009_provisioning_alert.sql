-- An accepted call whose provisioning stays uncertain raises the fixed-code room_cleanup_stuck alert once
-- per record, on the same thresholds as cleanup records (T-016 fix pass 2, F-T-016-12). Nothing settles a record.
ALTER TABLE room_provisioning
  ADD COLUMN attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN alerted boolean NOT NULL DEFAULT false;
