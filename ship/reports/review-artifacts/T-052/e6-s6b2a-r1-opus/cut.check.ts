// Question 5: the connection of the real process is cut while it reads. The base's process and the reviewed one, side by side.
// @ts-nocheck
import { spawn } from "node:child_process";
import { makeKit } from "./kit.ts";

const { world, sql } = makeKit();
const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const backend = `${top}/projects/yaarian/services/backend`, mine = `${top}/data/t052-s6b2a-o`;
const MAIN = { base: `${mine}/old/projects/yaarian/services/backend/src/safety/erase/main.ts`, head: `${backend}/src/safety/erase/main.ts` };

function cli(which, command) {
  const u = new URL(world.pool.options.connectionString); u.searchParams.set("application_name", "report_cli");
  const child = spawn(process.execPath, ["--import", `${mine}/old-packages.mjs`, "--import", "tsx", MAIN[which], command], { cwd: backend,
    env: { ...process.env, DEPLOY_ENV: "test", ERASING: "chats", DATABASE_URL: u.href } });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  return new Promise((done) => child.on("close", (code) => done({ code, out: out.trim(), err: err.trim() })));
}

for (const which of ["base", "head"]) for (const command of ["check", "dry-run"]) it(`${which} ${command}: a cut connection ends in erase_failed`, async () => {
  const free = await cli(which, command);
  expect([free.code, free.err]).toEqual([0, ""]); // the process itself runs
  const holder = await world.pool.connect();
  try {
    await holder.query("BEGIN"); await holder.query("LOCK TABLE friendships IN ACCESS EXCLUSIVE MODE");
    const running = cli(which, command);
    let cut = 0;
    for (let i = 0; i < 200 && !cut; i++) {
      cut = (await sql("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'report_cli' AND wait_event_type = 'Lock'")).length;
      await new Promise((r) => setTimeout(r, 50));
    }
    const said = await running;
    console.log(which, command, "cut", cut, "exit", said.code, "stdout", JSON.stringify(said.out), "stderr", JSON.stringify(said.err.slice(0, 160)), "lines", said.err.split("\n").length);
    expect([said.code, said.out, said.err]).toEqual([1, "", "erase_failed"]);
  } finally { await holder.query("ROLLBACK"); holder.release(); }
});
