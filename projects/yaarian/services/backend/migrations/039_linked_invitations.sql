-- T-053 K3c1: an invitation code may name one closed account whose line and blocks the new account takes over.
-- A used code is deleted, so nothing leads from a code to an account afterwards except the line_id they share.
ALTER TABLE invitations ADD COLUMN after_account_id text REFERENCES accounts (id);
