// Questions 4 and 5: the real process when the time ends, when its connection is cut, when a table is missing, and with a
// report held open in the middle: does anything of the server wait for it? Runs at both heads (COMMANDS=check for the first).
// @ts-nocheck
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { makeKit } from "./kit.ts";

const { Pool } = createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/package.json")("pg");

const kit = makeKit();
const { world, sql, erase, make, draw, random, minutes, tapped, clean } = kit;
const COMMANDS = (process.env.COMMANDS ?? "check,dry-run").split(",");
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const url = () => { const u = new URL(world.pool.options.connectionString); u.searchParams.set("application_name", "report_cli"); return u.href; };
function cli(command, databaseUrl = url()) {
  const from = performance.now();
  const child = spawn(process.execPath, ["--import", "tsx", "src/safety/erase/main.ts", command], { cwd: backend,
    env: { ...process.env, DEPLOY_ENV: "test", ERASING: "chats", DATABASE_URL: databaseUrl } });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  return new Promise((done) => child.on("close", (code) => done({ code, out: out.trim(), err: err.trim(), ms: Math.round(performance.now() - from) })));
}
const open = async () => (await sql("SELECT pid, state, wait_event_type FROM pg_stat_activity WHERE application_name = 'report_cli'"));

it("ends in its word and in exit 1 after 60 s, and leaves nothing open", async () => {
  const holder = await world.pool.connect();
  try {
    await holder.query("SET idle_in_transaction_session_timeout = 0");
    await holder.query("BEGIN"); await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
    const ran = await Promise.all(COMMANDS.map((command) => cli(command)));
    ran.forEach((r, i) => console.log(COMMANDS[i], JSON.stringify(r)));
    console.log("left", JSON.stringify(await open()));
    for (const r of ran) expect([r.code, r.out, r.err]).toEqual([1, "erase_timed_out", ""]);
    expect(await open()).toEqual([]);
  } finally { await holder.query("ROLLBACK"); holder.release(true); }
});

it("says only a fixed word when its connection is cut or a table is gone", async () => {
  await make(draw(random(9)));
  const holder = await world.pool.connect();
  try {
    await holder.query("BEGIN"); await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
    for (const command of COMMANDS) {
      const running = cli(command);
      for (let i = 0; i < 200 && !(await open()).some((r) => r.wait_event_type === "Lock"); i++) await new Promise((r) => setTimeout(r, 50));
      const cut = await sql("SELECT pg_terminate_backend(pid) AS cut FROM pg_stat_activity WHERE application_name = 'report_cli'");
      const r = await running;
      console.log("cut", command, cut.length, JSON.stringify(r));
      expect([r.code, r.out]).toEqual([1, ""]);
      expect.soft(r.err).toBe("erase_failed");
    }
  } finally { await holder.query("ROLLBACK"); holder.release(); }
  await sql("ALTER TABLE pair_notice RENAME TO pair_notice_x");
  try {
    for (const command of COMMANDS) { const r = await cli(command); console.log("no table", command, JSON.stringify(r)); expect([r.code, r.out, r.err]).toEqual([1, "", "erase_failed"]); }
  } finally { await sql("ALTER TABLE pair_notice_x RENAME TO pair_notice"); }
});

it("holds up no writer, no step of the loop and no raise of the era while it stands open in the middle", async () => {
  for (const command of COMMANDS) {
    await make(draw(random(12), { lines: [48] }));
    const other = new Pool({ connectionString: world.pool.options.connectionString, max: 1, lock_timeout: 1000 });
    let looked = false; const locks = [];
    const pool = tapped(async (text, run, db) => {
      const result = await run();
      if (!looked && text.includes("call_participants") === false && text.includes("erased_at IS NULL") && text.includes("accounts a")) {
        looked = true;
        const pid = (await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
        locks.push(...(await other.query("SELECT DISTINCT mode FROM pg_locks WHERE pid = $1", [pid])).rows.map((r) => r.mode));
        const from = performance.now();
        await other.query("BEGIN"); await other.query("LOCK TABLE friendships, consents, calls, accounts, erase_line IN EXCLUSIVE MODE"); await other.query("ROLLBACK");
        await other.query("UPDATE accounts SET bio = bio"); await other.query("UPDATE erase_line SET line = line");
        await minutes(2);
        locks.push(`${Math.round(performance.now() - from)} ms beside it`);
        locks.push(`xid ${(await other.query("SELECT backend_xid FROM pg_stat_activity WHERE pid = $1", [pid])).rows[0].backend_xid}`);
      }
      return result;
    });
    const before = await erase(command); const said = await erase(command, {}, pool); const now = await erase(command);
    console.log(command, "looked", looked, locks.join("; "), "same counts as before the writers:", JSON.stringify(said.lines.slice(2)) === JSON.stringify(before.lines.slice(2)), "after them others:", JSON.stringify(now.lines.slice(2)) !== JSON.stringify(before.lines.slice(2)));
    expect(looked).toBe(true);
    expect(said.lines.slice(2)).toEqual(before.lines.slice(2));
    await other.end(); await clean();
  }
});
