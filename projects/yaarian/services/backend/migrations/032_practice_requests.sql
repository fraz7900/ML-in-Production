-- T-041 S6e1 (design section 11): whether this person wants to be asked for practice calls, by anybody. Off holds new
-- requests to them. A constant default rewrites no table: the lock on accounts is exclusive for a moment only. An older
-- server does not read the column, so switch practice calls off before a rollback.
ALTER TABLE accounts ADD COLUMN practice_requests boolean NOT NULL DEFAULT true;
