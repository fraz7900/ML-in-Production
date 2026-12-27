// Task 4: the mark as UTC text, taken out of the REAL loop: which text does it send, and is it the same moment again for every
// DateStyle, TimeZone and number of microseconds, on the writing and on the reading side?
import { db } from "./base.mts";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts";
const p = await db("smarktext");
const q = async (sql: string, a?: unknown[]) => (await p.query(sql, a)).rows;
const moments = ["2025-12-31 23:59:59.999999+00", "2026-01-01 00:00:00+00", "2026-01-01 00:00:00.000001+00", "2026-01-01 00:00:00.1+00", "2025-03-04 01:00:00.123456+00",
  "1999-12-31 23:59:59.999999+00", "1970-01-01 00:00:00.5+00", "1969-12-31 23:59:59.000009+00", "1900-01-01 00:00:00.000001+00", "0099-05-06 07:08:09.000010+00",
  "2024-02-29 12:00:00.654321+00", "2025-10-26 01:30:00.000001+00", "2025-10-26 02:30:00.000001+00", "2025-11-02 05:30:00.7+00", "2025-11-02 06:30:00.7+00"];
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,40)n`);
for (const [i, m] of moments.entries()) await q("INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES($1,'1',$2,'0090-01-01',$3)", ["f" + String(i).padStart(2, "0"), String(i + 10), m]);
const styles = ["ISO, MDY", "ISO, DMY", "ISO, YMD", "SQL, MDY", "SQL, DMY", "Postgres, MDY", "Postgres, DMY", "German", "German, DMY"];
const zones = ["UTC", "Asia/Shanghai", "Asia/Kolkata", "Asia/Kathmandu", "America/New_York", "Europe/London", "Pacific/Kiritimati", "Pacific/Marquesas", "<+05:45>-05:45", "Africa/Monrovia"];
let runs = 0, wrong = 0, orders = 0; const texts = new Set<string>();
const c: any = await p.connect();
for (const style of styles) for (const zone of zones) {
  await c.query(`SET DateStyle TO '${style}'`); await c.query(`SET TIME ZONE '${zone}'`);
  const expected = (await c.query("SELECT id FROM friendships ORDER BY removed_at, id")).rows.map((r: any) => r.id);
  // Every step fails, so the mark goes once around one by one: each due pair must be tried once, in the order of the moments.
  const tried: string[] = [];
  const pool: any = { async query(sql: string, args: any[]) {
    const r = await c.query(sql, args);
    if (sql.includes(" AS ended")) {
      tried.push(r.rows[0].id);
      for (const row of r.rows) { runs++; texts.add(row.ended); const ok = (await c.query("SELECT removed_at = $1::timestamptz AS ok FROM friendships WHERE id=$2", [row.ended, row.id])).rows[0].ok; if (!ok) { wrong++; console.log("WRONG", style, zone, row); } }
    }
    return r;
  }, connect: async () => { if (stepping) throw new Error("fails"); return { query: (a: any, b: any) => c.query(a, b), release() { stepping = true; } }; } };
  let stepping = false;
  const loop = createEraseLoop({ pool, mode: "chats", warn: () => undefined, candidateLimit: 1, now: () => 0 });
  for (let i = 0; i < moments.length * 2; i++) { stepping = false; await loop.tick(); }
  await loop.close();
  orders++;
  if (JSON.stringify(tried) !== JSON.stringify([...expected, ...expected])) { wrong++; console.log("ORDER", style, zone, tried.join(), expected.join()); }
}
console.log({ settings: orders, texts: texts.size, moments: moments.length, compared: runs, wrong }); console.log([...texts].slice(0, 15));
c.release(); await p.end();
