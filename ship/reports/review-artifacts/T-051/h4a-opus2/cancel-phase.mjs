// Round 2 review of T-051 H4a: does Postgres hold the value of a message when the proof cancels it?
// Run under the lock: node data/h4a-review2/cancel-phase.mjs   (about 20 s, one container of its own, no volume)
// Postgres is set to write the parameters of a failed statement. The same INSERT, sent as the server sends it
// ($1 with a bound value), is cancelled twice: while it waits for a locked table, as in held(), and while it runs.
import { spawnSync, spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const NAME = "yaarian-set-rev5-o-pg";
const IMAGE = "postgres:16.16-alpine@sha256:32d89e53fae4fdd5b1dfc4d5b3bab30ddc63bc11828467ac89f80e4fcb9ae585";
const docker = (...args) => spawnSync("docker", args, { encoding: "utf8" });
const PSQL = ["exec", "-i", NAME, "psql", "-X", "-A", "-t", "-h", "127.0.0.1", "-U", "postgres"];
const psql = (sql) => new Promise((resolve) => {
  const child = spawn("docker", PSQL);
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", () => resolve(out.trim()));
  child.stdin.end(sql);
});
const waitFor = async (sql) => {
  for (let tries = 0; tries < 40; tries += 1) {
    const seen = await psql(sql);
    if (/^\d+$/.test(seen)) return seen;
    await sleep(250);
  }
  throw new Error("not seen in time");
};
const insert = (value) => psql(`INSERT INTO messages VALUES ($1) \\bind ${value} \\g\n`);
const report = (name, value) => {
  const { stdout, stderr } = docker("logs", NAME);
  const lines = `${stdout}\n${stderr}`.split("\n").filter((one) => one.includes(value)).length;
  console.log(`${name}: the value stands on ${lines} lines of the log`);
};

const made = docker("run", "-d", "--rm", "--pull", "never", "--name", NAME, "--network", "none",
  "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE, "postgres",
  "-c", "log_min_messages=warning", "-c", "log_min_error_statement=error", "-c", "log_error_verbosity=default",
  "-c", "log_parameter_max_length_on_error=-1");
try {
  if (made.status !== 0) throw new Error(made.stderr);
  await waitFor("SELECT 1;\n");
  await psql("CREATE TABLE messages (text text);\n");
  const pid = "SELECT pid FROM pg_stat_activity WHERE query LIKE 'INSERT INTO messages%' AND state = 'active' AND wait_event_type = ";

  const holder = psql("BEGIN; LOCK TABLE messages IN EXCLUSIVE MODE; SELECT pg_sleep(20); COMMIT;\n");
  await sleep(1_000);
  const first = insert("mktextwaitinglock");
  await psql(`SELECT pg_cancel_backend(${await waitFor(`${pid}'Lock';\n`)});\n`);
  console.log(`waiting for the table: ${(await first).split("\n")[0]}`);
  report("waiting for the table, as in held()", "mktextwaitinglock");
  await psql("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE '%pg_sleep(20)%' AND pid <> pg_backend_pid();\n");
  await holder;

  await psql("CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(20); RETURN NEW; END $$;\n"
    + "CREATE TRIGGER hold BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION hold();\n");
  const second = insert("mktextwhilerunning");
  await psql(`SELECT pg_cancel_backend(${await waitFor(`${pid}'Timeout';\n`)});\n`);
  console.log(`while it runs: ${(await second).split("\n")[0]}`);
  report("while it runs (a trigger that sleeps)", "mktextwhilerunning");
} finally {
  docker("rm", "-f", NAME);
}
