-- T-041 S4a (D-252): when this person's email was confirmed. A time, never an address; never sent to anybody and never
-- logged. No server code writes it before the email task. While it is NULL for either person, every practice call is
-- refused. No default and no backfill: NULL means "not confirmed".
ALTER TABLE accounts ADD COLUMN email_confirmed_at timestamptz;
