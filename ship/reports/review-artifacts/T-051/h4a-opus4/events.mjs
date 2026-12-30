// Round 4 review of T-051 H4a: the script's own `signalled` (its text is taken out of the file, not copied) against
// real Docker events of two throwaway containers. From projects/yaarian, under the lock:
//   node ../../data/h4a-review4/events.mjs
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";

const ts = createRequire(`${process.cwd()}/package.json`)("typescript");
const IMAGE = "yaarian-backend:t051-h9a";
const [A, B] = ["yaarian-set-rev10-o-a", "yaarian-set-rev10-o-b"];
const ROUNDS = 15;

// As exec() of server-set.ts: stdout and stderr joined.
const calls = [];
const exec = (command, args) => new Promise((resolve) => {
  const child = spawn(command, args);
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => {
    if (args.includes("events")) calls.push({ code, out });
    resolve({ code, out });
  });
});

const source = readFileSync("scripts/try-server-logs.ts", "utf8");
const from = source.indexOf("const now = ()");
const to = source.indexOf("const killContainer");
if (from < 0 || to < from) throw new Error("the function was not found");
const js = ts.transpileModule(source.slice(from, to), { compilerOptions: { target: "ES2022" } }).outputText;
const make = (run) => new Function("exec", `${js}; return { now, signalled };`)(run);
const { now, signalled } = make(exec);
const failing = make((command, args) => exec(command, ["-H", "unix:///nonexistent/docker.sock", ...args]));
// A client that prints a warning on stderr, whatever comes after it.
const warning = make((command, args) => exec("sh", ["-c", "echo 'WARNING: something' >&2; exec docker \"$@\"", "sh", ...args]));

let wrong = 0;
const expect = (name, got, wanted) => {
  if (got !== wanted) wrong += 1;
  console.log(`${got === wanted ? "ok   " : "WRONG"} ${name}: ${got}`);
};
const docker = async (...args) => {
  const done = await exec("docker", args);
  if (done.code !== 0) throw new Error(`docker ${args[0]}: ${done.out}`);
  return done.out.trim();
};
const start = (name) => docker("run", "-d", "--pull", "never", "--network", "none", "--name", name,
  "--entrypoint", "sleep", IMAGE, "600");

try {
  const [a, b] = [await start(A), await start(B)];
  let since = now();
  await sleep(300);
  expect("nothing happened yet", await signalled(a, since), false);
  await docker("kill", "-s", "TERM", b);
  expect("only the other container got a signal: this one", await signalled(a, since), false);
  expect("only the other container got a signal: the other", await signalled(b, since), true);
  await docker("exec", a, "true");
  expect("an exec in this container is no signal", await signalled(a, since), false);

  // As the script does: stop runs on, and it is asked again and again until the line is there.
  const waits = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    since = now();
    const begun = Date.now();
    const stopped = docker("stop", "-t", "1", a);
    let seen = false;
    while (!seen && Date.now() - begun < 10_000) {
      seen = await signalled(a, since);
      if (!seen) await sleep(100);
    }
    if (seen) waits.push(Date.now() - begun);
    await stopped;
    await docker("start", a);
  }
  expect(`docker stop seen in all ${ROUNDS} rounds`, waits.length === ROUNDS, true);
  console.log(`      seen after ${Math.min(...waits)} to ${Math.max(...waits)} ms`);
  expect("a signal before `since` does not count", await signalled(a, now()), false);

  since = now();
  await docker("kill", a);
  expect("docker kill", await signalled(a, since), true);
  expect("a client that also warns, with a signal", await warning.signalled(a, since), true);
  expect("a client that only warns, no signal", await warning.signalled(a, now()), false);
  const good = calls.filter((one) => one.out.includes(" container kill "));
  expect("every call that printed the line ended with 0", good.every((one) => one.code === 0), true);
  console.log(`      a line: ${good.at(-1).out.trim().split("\n").at(-1).slice(0, 120)}`);
  expect("docker events that fails, though a signal was sent", await failing.signalled(a, since), false);
  console.log(`      it printed, exit ${calls.at(-1).code}: ${calls.at(-1).out.trim().slice(0, 100)}`);
} finally {
  for (const name of [A, B]) console.log(`removed ${(await exec("docker", ["rm", "-f", name])).out.trim()}`);
}
console.log(wrong === 0 ? "all as wanted" : `${wrong} WRONG`);
process.exitCode = wrong === 0 ? 0 : 1;
