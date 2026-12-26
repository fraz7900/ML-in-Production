-- T-055: a short bio, the question on top of a friendship, and the bio kept with a report. Only additions: a constant default
-- rewrites no row, and every check is NOT VALID, so no row is read while a table is held. An older server reads and writes
-- none of the columns: its new accounts have an empty bio, its friendships no question, its reports no bio.
-- The bound is one of length only (320 characters), never the rules of the day: a bio stored under earlier rules stays.
ALTER TABLE accounts ADD COLUMN bio text NOT NULL DEFAULT '';
ALTER TABLE accounts ADD CONSTRAINT accounts_bio_check CHECK (char_length(bio) <= 320) NOT VALID;

-- The question of the accepted request: who of the two asked, the prompt and its placeholder value. All or none.
ALTER TABLE friendships ADD COLUMN opener_asked_by text;
ALTER TABLE friendships ADD COLUMN opener_prompt_id text;
ALTER TABLE friendships ADD COLUMN opener_language text;
ALTER TABLE friendships ADD COLUMN opener_interest text;
ALTER TABLE friendships ADD CONSTRAINT friendships_opener_check CHECK (
  (opener_asked_by IS NULL) = (opener_prompt_id IS NULL)
  AND (opener_prompt_id IS NOT NULL OR (opener_language IS NULL AND opener_interest IS NULL))
  AND (opener_asked_by IS NULL OR opener_asked_by IN (account_a, account_b))) NOT VALID;

-- The target's bio as it stood when somebody reported from the profile. It lives and goes with its report.
ALTER TABLE reports ADD COLUMN bio text;
ALTER TABLE reports ADD CONSTRAINT reports_bio_check CHECK (
  bio IS NULL OR (context = 'profile' AND char_length(bio) BETWEEN 1 AND 320)) NOT VALID;
