// Task 2: every kind of work that is put off to COMMIT, seen from a second connection that really waits for the row.
import { db } from "./base.mts";
import { traced, sleep, describe } from "./kit.mts";
import { transact } from "../../projects/yaarian/services/backend/src/db.ts";
const p = await db("sdefer");
const q = async (sql: string, a?: unknown[]) => (await p.query(sql, a)).rows;
await q(`CREATE TABLE t(id int PRIMARY KEY, val text); CREATE TABLE u(id int PRIMARY KEY, val text); CREATE TABLE parent(id int PRIMARY KEY);
 CREATE TABLE child(id int PRIMARY KEY, pid int REFERENCES parent DEFERRABLE INITIALLY DEFERRED, val text);
 CREATE TABLE child2(id int PRIMARY KEY, pid int CONSTRAINT late_fk REFERENCES parent DEFERRABLE INITIALLY IMMEDIATE, val text);
 INSERT INTO parent VALUES (1),(2); INSERT INTO t VALUES (1,'old'),(2,'old'),(3,'old'),(4,'old'); INSERT INTO u VALUES (1,'old');
 INSERT INTO child VALUES (1,1,'old'); INSERT INTO child2 VALUES (1,1,'old');
 CREATE FUNCTION slow() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.id=1 THEN PERFORM pg_sleep(2); END IF; RETURN NEW; END$$;
 CREATE FUNCTION more() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.id=2 THEN UPDATE u SET val='new' WHERE id=1; END IF; RETURN NEW; END$$;
 CREATE FUNCTION bad() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.id=3 THEN RAISE EXCEPTION 'original refusal' USING ERRCODE='23514'; END IF; RETURN NEW; END$$;
 CREATE FUNCTION many() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.id=4 AND length(NEW.val)<40 THEN PERFORM pg_sleep(0.1); UPDATE t SET val=NEW.val||'x' WHERE id=4; END IF; RETURN NEW; END$$;
 CREATE CONSTRAINT TRIGGER a AFTER UPDATE ON t DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION slow();
 CREATE CONSTRAINT TRIGGER b AFTER UPDATE ON t DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION more();
 CREATE CONSTRAINT TRIGGER c AFTER UPDATE ON t DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION bad();
 CREATE CONSTRAINT TRIGGER d AFTER UPDATE ON t DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION many();
 CREATE CONSTRAINT TRIGGER e AFTER UPDATE ON u DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION slow()`);
const cases: Array<[string, string, string, string?]> = [
  ["constraint trigger that sleeps", "UPDATE t SET val='new' WHERE id=1", "SELECT val FROM t WHERE id=1 FOR UPDATE"],
  ["trigger that queues more put-off work", "UPDATE t SET val='new' WHERE id=2", "SELECT val FROM t WHERE id=2 FOR UPDATE"],
  ["chain of short put-off work (4 s in all)", "UPDATE t SET val='new' WHERE id=4", "SELECT val FROM t WHERE id=4 FOR UPDATE"],
  ["trigger that refuses", "UPDATE t SET val='new' WHERE id=3", "SELECT val FROM t WHERE id=3 FOR UPDATE"],
  ["late foreign key that waits for the parent", "UPDATE child SET pid=2,val='new' WHERE id=1", "SELECT val FROM child WHERE id=1 FOR UPDATE", "parent"],
  ["foreign key set DEFERRED by hand, waits", "SET CONSTRAINTS late_fk DEFERRED; UPDATE child2 SET pid=2,val='new' WHERE id=1", "SELECT val FROM child2 WHERE id=1 FOR UPDATE", "parent"],
  ["late foreign key without parent", "UPDATE child SET pid=99,val='new' WHERE id=1", "SELECT val FROM child WHERE id=1 FOR UPDATE"],
];
for (const [title, change, look, hold] of cases) {
  const waiter = await p.connect(); const holder = await p.connect();
  if (hold) { await holder.query("BEGIN"); await holder.query("SELECT 1 FROM parent WHERE id=2 FOR UPDATE"); }
  const { pool, t } = traced(p);
  const start = performance.now(); const ms = () => Math.round(performance.now() - start);
  let waiting: Promise<any> | undefined; let blocked = false;
  const err = await transact(pool, async (db: any) => {
    for (const s of change.split("; ")) await db.query(s);
    const pid = (await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    waiting = waiter.query(look).then((r: any) => [r.rows[0].val, ms()]);
    for (let i = 0; i < 40 && !blocked; i++) {
      blocked = (await q("SELECT $1=ANY(pg_blocking_pids($2)) AS b", [pid, (waiter as any).processID]))[0].b; if (!blocked) await sleep(5);
    }
  }, { statementTimeoutMs: 1000, transactionTimeoutMs: 1000 }).then(() => null, (e: any) => e);
  const heard = ms();
  const [seen, free] = await waiting!;
  console.log(JSON.stringify({ title, blocked, free, seen, heard, error: describe(err), sql: t.sql.slice(-4).map((x) => x[0]), commit: t.sql.some((x) => x[0] === "COMMIT"), releases: t.releases }));
  if (hold) await holder.query("ROLLBACK");
  holder.release(); waiter.release();
}
await p.end();
