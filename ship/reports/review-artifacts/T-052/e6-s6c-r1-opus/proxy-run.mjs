// node proxy-run.mjs <ms late for each answer of the database> <vitest args...>   (from services/backend)
// Runs the untouched tests through a TCP proxy that hands on every answer <ms> late: a stand-in for a slow machine.
import { spawn } from "node:child_process";
import { connect, createServer } from "node:net";

const [delay, ...args] = process.argv.slice(2);
const target = new URL(process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian"); // pragma: allowlist secret
const port = Number(target.port || 5432);
const server = createServer((client) => {
  const up = connect(port, "127.0.0.1");
  for (const socket of [client, up]) { socket.setNoDelay(true); socket.on("error", () => undefined); }
  // ONLY_STEP: late from the step's own `SET LOCAL lock_timeout` to its COMMIT or ROLLBACK, so that the setting up stays quick.
  let late = !process.env.ONLY_STEP;
  client.on("data", (chunk) => { if (process.env.ONLY_STEP && chunk.includes("SET LOCAL lock_timeout = 250")) late = true; up.write(chunk); });
  up.on("data", (chunk) => {
    const wait = late ? Number(delay) : 0;
    if (process.env.ONLY_STEP && /COMMIT|ROLLBACK/.test(chunk.toString("latin1"))) late = false;
    setTimeout(() => client.write(chunk), wait);
  });
  client.on("close", () => up.destroy());
  up.on("close", () => setTimeout(() => client.destroy(), Number(delay)));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
target.hostname = "127.0.0.1";
target.port = String(server.address().port);
const run = spawn("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers=1", "--reporter=verbose", ...args],
  { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, DATABASE_URL: target.href, YAARIAN_TEST_DATABASE: "yaarian_t052s6co_test" } });
let text = "";
run.stdout.on("data", (chunk) => { text += chunk; });
run.stderr.on("data", (chunk) => { text += chunk; });
const code = await new Promise((resolve) => run.on("close", resolve));
server.close();
console.log(`## ${delay} ms, exit ${code}`);
for (const line of new Set(text.replace(/\u001b\[[0-9;]*m/g, "").split("\n"))) {
  if (/^\s+× |^\s+Tests |^(AssertionError|\w*[eE]rror):/.test(line)) console.log(line.slice(0, 230));
}
process.exit(0);
