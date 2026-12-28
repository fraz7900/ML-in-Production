-- T-056 A2: the ground of the file store. Nothing reads or writes these tables yet, and no kind is allowed.
CREATE TABLE files (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES accounts(id),
  kind text NOT NULL,
  upload_key text NOT NULL,
  digest text NOT NULL,
  size int NOT NULL CHECK (size BETWEEN 1 AND 409600),
  made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  removed_at timestamptz,
  replaced_at timestamptz,
  taken_down_at timestamptz,
  CONSTRAINT files_one_per_key UNIQUE (owner_id, kind, upload_key),
  CONSTRAINT files_kind CHECK (kind = ANY (ARRAY[]::text[]))
);
-- Only the reference is checked at COMMIT (the bytes are written first). The cascade acts at once.
CREATE TABLE file_bytes (
  file_id text PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  bytes bytea NOT NULL
);
CREATE TABLE file_days (
  owner_id text NOT NULL REFERENCES accounts(id),
  kind text NOT NULL CONSTRAINT file_days_kind CHECK (kind = ANY (ARRAY[]::text[])),
  day date NOT NULL,
  n int NOT NULL CHECK (n > 0),
  PRIMARY KEY (owner_id, kind, day)
);
-- No reference to files: a copy outlives its file.
CREATE TABLE report_copies (
  file_id text PRIMARY KEY,
  kind text NOT NULL CONSTRAINT report_copies_kind CHECK (kind = ANY (ARRAY[]::text[])),
  size int NOT NULL CHECK (size BETWEEN 1 AND 409600),
  bytes bytea NOT NULL,
  CONSTRAINT report_copies_size CHECK (octet_length(bytes) = size)
);

-- A file is written once. Everything not named here is refused, so a later column is closed until it is added.
CREATE FUNCTION keep_file_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  free CONSTANT text[] := ARRAY['removed_at', 'replaced_at', 'taken_down_at'];
BEGIN
  IF to_jsonb(NEW) - free IS DISTINCT FROM to_jsonb(OLD) - free THEN
    RAISE EXCEPTION 'a file cannot be changed';
  END IF;
  IF (OLD.removed_at IS NOT NULL AND NEW.removed_at IS DISTINCT FROM OLD.removed_at)
    OR (OLD.replaced_at IS NOT NULL AND NEW.replaced_at IS DISTINCT FROM OLD.replaced_at) THEN
    RAISE EXCEPTION 'this mark is final';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER files_keep BEFORE UPDATE ON files FOR EACH ROW EXECUTE FUNCTION keep_file_row();

CREATE FUNCTION refuse_byte_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stored bytes cannot be changed';
END;
$$;
CREATE TRIGGER file_bytes_keep BEFORE UPDATE ON file_bytes FOR EACH ROW EXECUTE FUNCTION refuse_byte_change();
CREATE TRIGGER report_copies_keep BEFORE UPDATE ON report_copies FOR EACH ROW EXECUTE FUNCTION refuse_byte_change();

-- Bytes go only with their file. In the cascade the file is gone already, so it passes.
CREATE FUNCTION keep_file_bytes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    IF EXISTS (SELECT 1 FROM files) THEN
      RAISE EXCEPTION 'bytes go only with their file';
    END IF;
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM files WHERE id = OLD.file_id) THEN
    RAISE EXCEPTION 'bytes go only with their file';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER file_bytes_stay BEFORE DELETE ON file_bytes FOR EACH ROW EXECUTE FUNCTION keep_file_bytes();
CREATE TRIGGER file_bytes_stay_all BEFORE TRUNCATE ON file_bytes FOR EACH STATEMENT EXECUTE FUNCTION keep_file_bytes();

-- At COMMIT: a file that still exists has bytes of exactly its size, whatever its marks say.
CREATE FUNCTION require_file_bytes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM files f WHERE f.id = NEW.id AND NOT EXISTS (
    SELECT 1 FROM file_bytes b WHERE b.file_id = f.id AND octet_length(b.bytes) = f.size)) THEN
    RAISE EXCEPTION 'a file needs its bytes';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER files_need_bytes AFTER INSERT ON files DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION require_file_bytes();

CREATE INDEX files_removed ON files (removed_at) WHERE removed_at IS NOT NULL;
CREATE INDEX files_replaced ON files (replaced_at) WHERE replaced_at IS NOT NULL;
CREATE INDEX files_taken_down ON files (taken_down_at) WHERE taken_down_at IS NOT NULL;

ALTER TABLE file_bytes ALTER COLUMN bytes SET STORAGE EXTERNAL;
ALTER TABLE report_copies ALTER COLUMN bytes SET STORAGE EXTERNAL;
ALTER TABLE files ALTER COLUMN upload_key SET STATISTICS 0;
ALTER TABLE files ALTER COLUMN digest SET STATISTICS 0;
ALTER TABLE file_bytes ALTER COLUMN bytes SET STATISTICS 0;
ALTER TABLE report_copies ALTER COLUMN bytes SET STATISTICS 0;
