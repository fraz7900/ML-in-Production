// T-052 S7: a journal of every committed write to the tables of the test's own schema, kept by the database itself, so
// that what is written and put back between two looks is seen too. A rolled-back write leaves nothing. The triggers fire
// in replica mode too. The one exemption is a transaction in replica mode that says it moves the time (`s7.moving`),
// which world.clock does through db.move and asserts.
import type { Pool } from "pg";

type Row = Record<string, unknown>;
/** `onward`: for the line only, whether it is not earlier than it was, as the database compares it (microseconds). */
export type Write = { t: string; op: "INSERT" | "UPDATE" | "DELETE" | "TRUNCATE"; was: Row; became: Row;
  onward: boolean | null };

export const written = (writes: Write[]) =>
  writes.map((w) => `${w.t} ${w.op} ${JSON.stringify(w.was)} -> ${JSON.stringify(w.became)}`);

export async function journal(pool: Pool) {
  const s = (await pool.query<{ s: string }>("SELECT current_schema() AS s")).rows[0]!.s;
  // An UPDATE that changes nothing is not written down; a TRUNCATE has no rows and is written down as one line.
  await pool.query(`CREATE TABLE ${s}.s7_journal (n bigserial PRIMARY KEY, t text NOT NULL, op text NOT NULL,
      was jsonb, became jsonb);
    CREATE FUNCTION ${s}.s7_note() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('s7.moving', true) = 'on' AND current_setting('session_replication_role') = 'replica'
        THEN RETURN NULL; END IF;
      IF TG_OP <> 'UPDATE' OR to_jsonb(OLD) IS DISTINCT FROM to_jsonb(NEW) THEN
        INSERT INTO ${s}.s7_journal (t, op, was, became) VALUES (TG_TABLE_NAME, TG_OP, to_jsonb(OLD), to_jsonb(NEW));
      END IF;
      RETURN NULL;
    END $$;
    DO $$ DECLARE name text; BEGIN
      FOR name IN SELECT table_name FROM information_schema.tables
        WHERE table_schema = '${s}' AND table_type = 'BASE TABLE' AND table_name <> 's7_journal' LOOP
        EXECUTE format('CREATE TRIGGER s7_rows AFTER INSERT OR UPDATE OR DELETE ON ${s}.%I
          FOR EACH ROW EXECUTE FUNCTION ${s}.s7_note()', name);
        EXECUTE format('CREATE TRIGGER s7_all AFTER TRUNCATE ON ${s}.%I
          FOR EACH STATEMENT EXECUTE FUNCTION ${s}.s7_note()', name);
        EXECUTE format('ALTER TABLE ${s}.%I ENABLE ALWAYS TRIGGER s7_rows, ENABLE ALWAYS TRIGGER s7_all', name);
      END LOOP;
    END $$`);
  return {
    // Taken at rest: a write still under way could get a lower number than this and be missed.
    mark: async () => Number((await pool.query("SELECT coalesce(max(n), 0) AS n FROM s7_journal")).rows[0].n),
    since: async (mark: number) =>
      (await pool.query<Write>(`SELECT t, op, was, became, CASE WHEN t = 'erase_line'
          THEN (became->>'line')::timestamptz >= (was->>'line')::timestamptz END AS onward
        FROM s7_journal WHERE n > $1 ORDER BY n`, [mark])).rows,
  };
}
