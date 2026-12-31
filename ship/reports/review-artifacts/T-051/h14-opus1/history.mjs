// services/backend/README.md, "For the first outside test", step 1: the new statement typed at an interactive psql of my own
// Postgres (in memory), with a made-up password. Then: does psql's history file hold it? Usage: node history.mjs
import { spawn, spawnSync } from "node:child_process";
const NAME = "yaarian-guide-rev-o-postgres-1";
const child = spawn("script", ["-qec", `docker exec -it ${NAME} psql -U postgres`, "/dev/null"],
  { env: { PATH: process.env.PATH, HOME: process.env.HOME, TERM: "xterm" } });
setTimeout(() => child.kill("SIGKILL"), 10_000).unref();
let out = "", step = 0;
const steps = ["CREATE ROLE outside_test_role LOGIN PASSWORD 'madeUpForThisTry';\r", "\\q\r"];
child.stdout.on("data", (chunk) => {
  out += chunk;
  if (step < steps.length && out.split("postgres=# ").length - 1 > step) child.stdin.write(steps[step++]);
});
child.on("close", (code) => {
  const file = spawnSync("docker", ["exec", NAME, "sh", "-c", "cat ~/.psql_history"], { encoding: "utf8" });
  console.log("psql ended", code, "- role made:", out.includes("CREATE ROLE\r"), "- the history file holds the password:", file.stdout.includes("madeUpForThisTry"));
});
