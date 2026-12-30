// The built command's count against what the staff menu lists, in random worlds of urgent reports only; then many reports.
import { execFileSync } from "node:child_process";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-astra/projects/yaarian/services/backend";
const WORLDS = 60;
const pick = <T>(from: readonly T[]): T => from[Math.floor(Math.random() * from.length)]!;

async function main() {
  const { isolatedDatabase } = await import(`${BACKEND}/src/test-db.ts`);
  const { listReports } = await import(`${BACKEND}/dist/staff/read.js`);
  const { urgentWaiting } = await import(`${BACKEND}/dist/staff/urgent.js`);
  const db = await isolatedDatabase();
  const sql = async (text: string, args: unknown[] = []) => (await db.pool.query(text, args)).rows;
  let wrong = 0; let waitingWorlds = 0; let aboutReader = 0;
  try {
    for (let w = 0; w < WORLDS; w++) {
      const people: { id: string; status: string }[] = [];
      for (let i = 0; i < 9; i++) {
        const line = pick([null, ...["1", "2", "3"].map((n) => `${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}`)]);
        const id = `acct_w${w}_${i}`.padEnd(26, "A");
        // One living account per phone: a second one there is closed.
        const taken = line && (await sql("SELECT 1 FROM accounts WHERE line_id = $1 AND status <> 'closed'", [line])).length;
        const status = taken ? "closed" : pick(["active", "suspended", "banned", ...line ? ["closed"] : []]);
        await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult, line_id, status, closed_at)
          VALUES ($1, $2, '2026-12-16', true, $3, $4, $5)`, [id, `w${w}i${i}`, line, status,
          status === "closed" ? new Date() : null]);
        people.push({ id, status });
      }
      for (let r = 0; r < 14; r++) {
        const [by, about] = [pick(people), pick(people)];
        if (by === about) continue;
        const opened = Math.random() < 0.4; const preserved = Math.random() < 0.3;
        await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, opened_at, preserved, preserved_at, retain_until)
          VALUES ($1,$2,$3,'profile',$4,now() - make_interval(hours => $5),$6,$7,$8,now() + interval '400 days')`,
        [`rpt_w${w}_${r}`, by.id, about.id, pick(["minor_safety", "threats_or_violence", "self_harm"]), r,
          opened ? new Date() : null, preserved, preserved ? new Date() : null]);
      }
      const living = people.filter((p) => p.status !== "closed");
      const reader = Math.random() < 0.7 && living.length ? pick(living).id : undefined;
      let menu = 0;
      for (let page = 0; ; page++) {
        const shown = await listReports(db.pool, { staff: "s1", ...reader && { account: reader } }, page);
        if (shown.answer !== "shown") throw new Error(shown.answer);
        menu += shown.view.list.reduce((sum: number, l: { unopened: number }) => sum + l.unopened, 0);
        if ((page + 1) * 10 >= shown.view.lines) break;
      }
      const { line, code } = await urgentWaiting(db.pool, reader);
      const said = Number(/^urgent_unopened=(\d+) /.exec(line)![1]);
      if (said !== menu || code !== (menu ? 1 : 0)) { wrong++; console.log(`world ${w}: menu ${menu}, command ${line} code ${code}`); }
      if (menu) waitingWorlds++;
      if (!line.includes("about_reader=0")) aboutReader++;
      await sql("ALTER TABLE staff_log DISABLE TRIGGER USER; TRUNCATE accounts, staff_log CASCADE; ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_stamp; ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_no_change");
    }
    console.log(`worlds ${WORLDS}, wrong ${wrong}, with something waiting ${waitingWorlds}, with about_reader ${aboutReader}`);

    await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'acct_big' || n, 'big' || n, '2026-12-16', true
      FROM generate_series(1, 2) n`);
    await sql(`INSERT INTO reports (id, reporter, target, context, category, text, created_at, retain_until, opened_at)
      SELECT 'rpt_big' || n, 'acct_big1', 'acct_big2', 'profile', CASE WHEN n % 3 = 0 THEN 'self_harm' ELSE 'other' END, repeat('x', 900),
        now() - interval '5 hours', now() + interval '30 days', CASE WHEN n % 2 = 0 THEN now() END FROM generate_series(1, 100000) n`);
    const env = { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL };
    const started = Date.now();
    let said = "";
    try { execFileSync(process.execPath, ["dist/staff/waiting.js"], { cwd: BACKEND, env }); } catch (error) {
      said = `exit ${(error as { status: number }).status} ${(error as { stdout: Buffer }).stdout}`;
    }
    console.log(`100000 reports: ${Date.now() - started} ms, ${said.trim()}`);
    // No extension, with reports waiting: what the caller sees.
    try { const bare = execFileSync(process.execPath, ["dist/staff/waiting"], { cwd: BACKEND, env });
    console.log(`with reports waiting, "node dist/staff/waiting": exit 0, output ${JSON.stringify(bare.toString())}`);
    } catch (err) { console.log("bare",err.status,err.stdout.toString()) }
    console.log("own connections left:", (await sql(`SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND application_name = '' AND pid <> pg_backend_pid()`))[0].n);
  } finally {
    await db.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });