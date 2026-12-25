-- T-048 S4: a request whose recipient must never see it, because they are line-blocked towards its sender (db.ts).
-- Set when the request is stored and never changed. A column with a constant default rewrites no table (see 029).
ALTER TABLE friend_requests ADD COLUMN held boolean NOT NULL DEFAULT false;
