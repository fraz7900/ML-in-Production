// Adversarial probe of infra/server/look.sh. Each case has its own copy of look.sh (its own lock) and its own PATH.
// Usage: node probe.mjs [filter]. No container, nothing leaves 127.0.0.1.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const LOOK = process.env.LOOK_UNDER_TEST ?? path.resolve(here, "../../projects/yaarian/infra/server/look.sh");
mkdirSync(path.join(here, "cases"), { recursive: true });
const root = mkdtempSync(path.join(here, "cases", "run-"));
const filter = process.argv[2] ?? "";

const REAL = {
  bash: "/usr/bin/bash", curl: "/usr/bin/curl", awk: "/usr/bin/mawk", flock: "/usr/bin/flock", cmp: "/usr/bin/cmp",
  ...Object.fromEntries(["timeout", "date", "env", "stat"].map((n) => [n, `/usr/bin/${process.env.TOOLS === "uutils" ? "" : "gnu"}${n}`])),
};
const iso = (ageSeconds) => new Date(Date.now() - ageSeconds * 1000).toISOString().replace("Z", "123456Z");
const state = (status = "running", health = "healthy", restarts = 0, age = 3600) => `${status} ${health} ${restarts} ${iso(age)}`;
const GOOD = "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok";
const fakeDocker = (over = {}) => {
  const say = { postgres: `echo '${state()}'`, redis: `echo '${state()}'`, backend: `echo '${state()}'`, info: "echo /var/lib/docker",
    logs: `echo '{"commit":"abc"}'`, urgent: `echo '${GOOD}'`, erase: "echo erasing=off; echo result=ok", ...over };
  return `#!/usr/bin/bash
CASE_DIR=\${0%/bin/*}
echo "docker $*" >> "$CASE_DIR/argv"
case "$1" in
  inspect) case "\${!#}" in *-postgres-1) ${say.postgres} ;; *-redis-1) ${say.redis} ;; *-backend-1) ${say.backend} ;; esac ;;
  info) ${say.info} ;;
  logs) ${say.logs} ;;
  exec) case "$*" in *waiting.js*) ${say.urgent} ;; *) ${say.erase} ;; esac ;;
esac
`;
};
const DF = `#!/usr/bin/bash
CASE_DIR=\${0%/bin/*}
printf 'df[%s]' "$@" >> "$CASE_DIR/argv"; echo >> "$CASE_DIR/argv"
printf 'Use%%\\n 40%%\\n'
`;
const FREE = `#!/usr/bin/bash
printf '       total used free shared buff/cache available\\nMem: 2000 1 1 1 1 900\\n'
`;
const HANG = "exec /usr/bin/sleep 100";
const sh = (body) => `#!/usr/bin/bash\n${body}\n`;

const cases = [];
const add = (name, world = {}) => cases.push({ name, ...world });

add("all well (mawk, GNU timeout and date)");
for (const tool of ["docker", "curl", "timeout", "awk", "date", "free", "df", "flock", "env", "stat", "cmp"]) {
  add(`${tool}: missing`, { tools: { [tool]: null } });
  add(`${tool}: ends 0 and says nothing`, { tools: { [tool]: sh("exit 0") } });
  add(`${tool}: fails`, { tools: { [tool]: sh("exit 1") } });
  add(`${tool}: nonsense, ends 0`, { tools: { [tool]: sh("echo zzz; exit 0") } });
  add(`${tool}: hangs`, { tools: { [tool]: sh(HANG) } });
}
add("daemon away: docker as it answers then", { docker: Object.fromEntries(["postgres", "redis", "backend", "info", "logs", "urgent", "erase"].map((k) => [k, "echo 'Cannot connect to the Docker daemon' >&2; exit 1"])) });
add("daemon away: info prints an empty line, 0", { docker: { info: "echo" } });
add("inspect without a health state", { docker: { redis: "echo running; echo 'template: nil' >&2; exit 1" } });
add("inspect: paused", { docker: { redis: `echo '${state("paused")}'` } });
add("inspect: starting", { docker: { backend: `echo '${state("running", "starting", 0, 3)}'` } });
add("inspect: restarting", { docker: { backend: `echo '${state("restarting", "unhealthy", 5, 3)}'` } });
add("inspect: half a line (no start time, 5 restarts)", { docker: { backend: "echo 'running healthy 5'" } });
add("inspect: half a line (no restarts)", { docker: { backend: "echo 'running healthy'" } });
add("inspect: started in the future (clock went back), 1 restart", { docker: { backend: `echo '${state("running", "healthy", 1, -7200)}'` } });
add("inspect: 1 restart 30 s ago", { docker: { postgres: `echo '${state("running", "healthy", 1, 30)}'` } });
add("logs: empty", { docker: { logs: ":" } });
add("logs: half then the client is killed", { docker: { logs: "echo '{\"commit\":\"a\"}'; kill -9 $$" } });
add("logs: word in a request line", { docker: { logs: `echo '{"method":"POST","route":"/v1/talk","status":503,"duration":3.2,"error":"talk_insert_met_row"}'` } });
add("logs: word with carriage return", { docker: { logs: "printf 'startup_failed\\r\\n'" } });
add("logs: 60 000 lines", { docker: { logs: `/usr/bin/yes '{"method":"GET","route":"/v1/discovery","status":200,"duration":12.34}' | /usr/bin/head -n 60000` } });
add("logs: 60 000 lines, the word first", { docker: { logs: `echo '{"error":"room_cleanup_stuck"}'; /usr/bin/yes '{"method":"GET","route":"/v1/discovery","status":200,"duration":12.34}' | /usr/bin/head -n 60000` } });
add("logs: 700 000 lines (50 MB)", { docker: { logs: `/usr/bin/yes '{"method":"GET","route":"/v1/discovery","status":200,"duration":12.34}' | /usr/bin/head -n 700000` } });
add("logs: other start words only", { docker: { logs: "echo redis_unreachable; echo runtime_failed" } });
add("info: a path with a space", { docker: { info: "echo '/mnt/my docker/lib'" } });
add("urgent: about_reader=1 waits 0", { docker: { urgent: "echo 'urgent_unopened=0 oldest_hours=none about_reader=1 result=ok'" } });
add("urgent: good line but exit 137", { docker: { urgent: `echo '${GOOD}'; exit 137` } });
add("urgent: good line twice", { docker: { urgent: `echo '${GOOD}'; echo '${GOOD}'` } });
add("urgent: good line after another", { docker: { urgent: `echo x; echo '${GOOD}'` } });
add("urgent: another program's result=ok", { docker: { urgent: "echo result=ok" } });
add("erase: result=ok but exit 1", { docker: { erase: "echo result=ok; exit 1" } });
add("erase: ok line then another line", { docker: { erase: "echo result=ok; echo x" } });
add("erase: timed out", { docker: { erase: "echo erase_timed_out; exit 1" } });
add("erase: usage line, 0", { docker: { erase: "echo 'usage: erase check'" } });
add("erase: xresult=ok", { docker: { erase: "echo xresult=ok" } });
add("everything of docker hangs and TERM is ignored", { docker: Object.fromEntries(["postgres", "redis", "backend", "info", "logs", "urgent", "erase"].map((k) => [k, "trap '' TERM; while :; do /usr/bin/sleep 1; done"])), tools: { df: sh("trap '' TERM; while :; do /usr/bin/sleep 1; done"), free: sh("trap '' TERM; while :; do /usr/bin/sleep 1; done") }, ready: "hang", service: "hang" });
add("commands of the server hang until the outer limit, services hang", { docker: { urgent: HANG, erase: HANG }, service: "hang" });
add("ready: 200 and then the body never ends", { ready: "half" });
add("ready: 204", { ready: 204 });
add("services redirect", { service: "redirect" });
add("services answer 200 without an end", { service: "half" });
for (const [name, env] of Object.entries({
  "port nonsense": { YAARIAN_LOOK_PORT: "abc MARKED" }, "port with a path": { YAARIAN_LOOK_PORT: "3000/MARKED" },
  "port 99999": { YAARIAN_LOOK_PORT: "99999" }, "project --help": { YAARIAN_LOOK_PROJECT: "--help" },
  "project with a command": { YAARIAN_LOOK_PROJECT: "$(touch MARKED)" },
  "memory limit words": { YAARIAN_LOOK_MIN_MEMORY_MB: "a[$(touch MARKED)]" }, "memory limit -1": { YAARIAN_LOOK_MIN_MEMORY_MB: "-1" },
  "memory limit 2^64": { YAARIAN_LOOK_MIN_MEMORY_MB: "18446744073709551616" }, "memory limit 2^63": { YAARIAN_LOOK_MIN_MEMORY_MB: "9223372036854775808" },
  "memory limit 0900": { YAARIAN_LOOK_MIN_MEMORY_MB: "0900" },
  "well address file://": { YAARIAN_LOOK_WELL_URL: "file:///etc/hostname" }, "well address with a quote": { YAARIAN_LOOK_WELL_URL: 'http://127.0.0.1:1/MARKED"' },
  "well address with a second line": { YAARIAN_LOOK_WELL_URL: 'http://127.0.0.1:1/MARKED\noutput = "MARKED"' },
  "all addresses unset": { YAARIAN_LOOK_WELL_URL: "", YAARIAN_LOOK_URGENT_URL: "", YAARIAN_LOOK_ERASING_URL: "" },
})) add(`setting: ${name}`, { env });
add("a proxy in the environment", { proxy: true });
add("~/.curlrc with a user agent and an output", { curlrc: 'user-agent = "MARKED"\nheader = "X-Marked: 1"\nverbose\n' });
add("children: addresses in argv or environment", { spy: true });
add("the script file is read-only", { readonly: true });
await import("./more.mjs").then((more) => more.default(add, { sh, state, GOOD, HANG, REAL }));
add("job killed with KILL while docker hangs", { docker: { urgent: HANG, erase: HANG, redis: HANG }, kill: "SIGKILL" });
add("job killed with TERM while docker hangs", { docker: { urgent: HANG, erase: HANG, redis: HANG }, kill: "SIGTERM" });

const pidsOf = (dir) => readdirSync("/proc").filter((pid) => /^\d+$/.test(pid)).filter((pid) => {
  try { return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8")) && readFileSync(`/proc/${pid}/environ`, "utf8").includes(`PATH=${dir}/bin\0`); } catch { return false; }
});
const alive = (dir) => pidsOf(dir).length;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let number = 0;
const locks = [];
async function run(one) {
  const dir = path.join(root, String(number++).padStart(3, "0"));
  const bin = path.join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  const script = path.join(dir, one.scriptName ?? "look.sh");
  copyFileSync(LOOK, script);
  const tools = { docker: fakeDocker(one.docker), df: DF, free: FREE, ...one.tools };
  for (const [name, target] of Object.entries(REAL)) if (!(name in tools) && !one.spy) symlinkSync(target, path.join(bin, name));
  if (one.spy) {
    for (const n of ["bash", "env", "stat", "cmp"]) symlinkSync(REAL[n], path.join(bin, n));
    for (const name of ["curl", "timeout", "awk", "date", "flock"]) tools[name] = sh(`CASE_DIR=\${0%/bin/*}; c=$(/usr/bin/grep -c secret /proc/$$/environ); a=$(/usr/bin/tr '\\0' ' ' < /proc/$$/cmdline | /usr/bin/grep -c secret); echo "${name} environ=$c cmdline=$a" >> "$CASE_DIR/spy"\nexec ${REAL[name]} "$@"`);
  }
  for (const [name, text] of Object.entries(tools)) if (text !== null) writeFileSync(path.join(bin, name), text, { mode: 0o755 });
  const calls = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      const secret = /secret-(\w+)/.exec(request.url)?.[1];
      if (secret || !request.url.startsWith("/readyz")) calls.push({ name: secret ?? request.url, line: `${request.method} ${request.url}`, headers: request.rawHeaders.filter((_, i) => i % 2 === 0), body });
      const how = secret ? one.service ?? 200 : one.ready ?? 200;
      if (how === "hang") return;
      if (how === "slow") { setTimeout(() => response.writeHead(200).end(), 3000); return; }
      if (how === "half") { response.writeHead(200, { "content-length": "10" }); response.write("x"); return; }
      if (how === "redirect") return response.writeHead(302, { location: "/followed" }).end();
      response.writeHead(how).end();
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  const proxied = [];
  let proxy;
  const env = { PATH: bin, HOME: dir, CASE_DIR: dir, YAARIAN_LOOK_PORT: String(port) };
  for (const name of ["WELL", "URGENT", "ERASING"]) env[`YAARIAN_LOOK_${name}_URL`] = `http://127.0.0.1:${port}/secret-${name.toLowerCase()}`;
  if (one.proxy) {
    proxy = createServer((request, response) => { proxied.push(`${request.method} ${new URL(request.url).pathname}`); response.writeHead(200).end(); }).listen(0, "127.0.0.1");
    await once(proxy, "listening");
    env.http_proxy = `http://127.0.0.1:${proxy.address().port}`;
  }
  if (one.curlrc) writeFileSync(path.join(dir, ".curlrc"), one.curlrc);
  Object.assign(env, one.env);
  const settings = path.join(dir, one.fileName ?? "settings");
  const own = Object.entries({ YAARIAN_LOOK_PROJECT: `yaarian-set-rev7-o-p${process.pid}-${path.basename(dir)}`, ...env }).filter(([name]) => name.startsWith("YAARIAN_LOOK_"));
  for (const [name] of own) delete env[name];
  locks.push(`/run/lock/${own[0][1]}-look.lock`);
  const text = own.map((pair) => `${pair.join("=")}\n`).join("");
  writeFileSync(settings, one.text ? one.text(text, port) : text, { mode: one.mode ?? 0o600 });
  one.before?.(dir, settings, env);
  if (one.readonly) { const { chmodSync } = await import("node:fs"); chmodSync(script, 0o444); }
  const began = Date.now();
  const child = spawn("/usr/bin/bash", [script, ...(one.args?.(settings) ?? [settings])], { env, cwd: dir, detached: true });
  let out = "", err = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { err += chunk; });
  let extra = "";
  if (one.kill) setTimeout(() => child.kill(one.kill), 1000);
  const ended = await Promise.race([once(child, "exit"), pause(70_000).then(() => null)]);
  const seconds = ((Date.now() - began) / 1000).toFixed(1);
  const left = alive(dir);
  if (one.kill || left) {
    let free = null;
    for (let i = 0; i < 15 && alive(dir); i++) await pause(1000);
    free = ((Date.now() - began) / 1000).toFixed(1);
    const taken = spawnSync("flock", ["-n", `/run/lock/${own[0][1]}-look.lock`, "true"]).status !== 0;
    extra += ` | the lock is then ${taken ? "STILL TAKEN" : "free"} | left at exit: ${left} processes, none after ${alive(dir) ? "MORE THAN 15 s more" : `${free} s`}`;
  }
  if (!ended) try { process.kill(-child.pid, "SIGKILL"); } catch { /* it has ended since */ }
  for (const pid of pidsOf(dir)) try { process.kill(Number(pid), "SIGKILL"); } catch { /* it has ended since */ }
  await pause(200);
  const bad = out.split("\n").filter((line) => line.endsWith(" not ok")).map((line) => line.slice(0, -7));
  const odd = out.split("\n").filter((line) => line && !/^[a-z_]+ (not )?ok$/.test(line));
  const called = calls.map((call) => call.name).sort();
  console.log(`${one.name}\n    exit ${ended ? ended[0] ?? ended[1] : "NONE in 70 s"} in ${seconds} s | called: ${called.join(" ") || "-"} | not ok: ${bad.join(" ") || "-"}${err ? ` | STDERR ${JSON.stringify(err.slice(0, 200))}` : ""}${odd.length ? ` | ODD ${JSON.stringify(odd)}` : ""}${/MARKED|secret/.test(out + err) ? " | SAID A SECRET" : ""}${extra}`);
  if (one.show || one.name.startsWith("all well") || one.curlrc) for (const call of calls) console.log(`    ${call.line} headers ${call.headers.join(",")} body ${JSON.stringify(call.body)}`);
  if (one.proxy) console.log(`    the proxy saw: ${proxied.join(", ")}`);
  if (one.spy) console.log(readFileSync(path.join(dir, "spy"), "utf8").replace(/^/gm, "    "));
  if (one.name.includes("a space")) console.log(`    ${readFileSync(path.join(dir, "argv"), "utf8").split("\n").filter((line) => line.startsWith("df")).join()}`);
  if (existsSync(path.join(dir, "MARKED"))) console.log("    A SETTING WAS RUN AS A COMMAND");
  server.closeAllConnections(); server.close(); proxy?.closeAllConnections(); proxy?.close();
}

const queue = cases.filter((one) => new RegExp(filter).test(one.name));
const workers = Array.from({ length: 10 }, async () => { for (let one; (one = queue.shift());) await run(one); });
await Promise.all(workers);
for (const lock of locks) try { unlinkSync(lock); } catch { /* none was made */ }
