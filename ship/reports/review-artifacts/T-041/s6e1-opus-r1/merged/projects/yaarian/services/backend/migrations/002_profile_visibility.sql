ALTER TABLE accounts ADD COLUMN profile_set boolean NOT NULL DEFAULT false;

UPDATE accounts SET profile_set = true
WHERE install_id IS NULL OR interests <> '{}' OR languages <> '{en}';
