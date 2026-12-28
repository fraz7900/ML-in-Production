-- T-052 S6a2: for the final count of an erasing (safety/erase/last-step.ts); nothing else reads by these columns.
-- invitations.after_account_id has none: the table stays small, as a code is deleted a day after it ends.
CREATE INDEX messages_by_sender ON messages (sender);
CREATE INDEX calls_by_caller ON calls (caller);
CREATE INDEX calls_by_callee ON calls (callee);
CREATE INDEX call_participants_by_account ON call_participants (account_id);
CREATE INDEX consents_by_account ON consents (account_id);
CREATE INDEX consent_owners_by_account ON consent_owners (account_id);
