// services/backend/README.md, "For the first outside test", step 1, the way with `psql`: the three things typed at an
// interactive psql of my own Postgres (in memory), a made-up password at the hidden prompt. Then: does the prompt show it,
// does psql's history hold it, does the login work from outside the container, with it and with a wrong one, and may the role
// make a table in its database? Usage: node role.mjs   (from projects/yaarian, for its `pg`)
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
const { Client } = createRequire(`${process.cwd()}/services/backend/package.json`)("pg");
const NAME = "yaarian-guide-rev2-o-postgres-1", PASSWORD = "madeUpForThisTry2";
const child = spawn("script", ["-qec", `docker exec -it ${NAME} psql -U postgres`, "/dev/null"],
  { env: { PATH: process.env.PATH, HOME: process.env.HOME, TERM: "xterm" } });
setTimeout(() => child.kill("SIGKILL"), 20_000).unref();
let out = "", from = 0, step = 0;
const steps = [["postgres=# ", "CREATE ROLE outside_test_role LOGIN;"], ["postgres=# ", "CREATE DATABASE outside_test_db OWNER outside_test_role;"],
  ["postgres=# ", "\\password outside_test_role"], ["Enter new password", PASSWORD], ["Enter it again", PASSWORD], ["postgres=# ", "\\q"]];
child.stdout.on("data", (chunk) => {
  out += chunk;
  const found = step < steps.length ? out.indexOf(steps[step][0], from) : -1;
  if (found < 0) return;
  from = found + steps[step][0].length;
  child.stdin.write(`${steps[step][1]}\r`);
  step += 1;
});
const login = async (password) => {
  const client = new Client({ host: "127.0.0.1", port: 27790, user: "outside_test_role", database: "outside_test_db", password });
  try {
    await client.connect();
    await client.query("CREATE TABLE made (n int)");
    return "in, and a table made";
  } catch (error) {
    return `refused: ${error.code ?? error.message}`;
  } finally {
    await client.end().catch(() => undefined);
  }
};
child.on("close", async (code) => {
  const file = spawnSync("docker", ["exec", NAME, "cat", "/root/.psql_history"], { encoding: "utf8" });
  console.log("psql ended", code, "- steps typed", step, "of", steps.length);
  console.log("the screen showed the password:", out.includes(PASSWORD));
  console.log("history, exit", file.status, "- holds the password:", file.stdout.includes(PASSWORD), "- its lines:");
  console.log(file.stdout.trim());
  console.log("login with it:", await login(PASSWORD));
  console.log("login with a wrong one:", await login("wrong"));
});
