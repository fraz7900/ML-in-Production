CREATE FUNCTION prevent_preserved_report_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'preserved reports cannot be deleted';
END;
$$;

CREATE TRIGGER prevent_preserved_report_delete BEFORE DELETE ON reports
  FOR EACH ROW WHEN (OLD.preserved) EXECUTE FUNCTION prevent_preserved_report_delete();
