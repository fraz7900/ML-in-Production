// look.sh against the real set, in memory, project yaarian-set-rev5-o1. A pretended service on 127.0.0.1.
// Every container and network it makes is removed at the end (down without -v; no volume is ever made).
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(here, "../../projects/yaarian/infra/server");
const LOOK = path.join(server, "look.sh");
const P = "yaarian-set-rev5-o1";
const BIG = "yaarian-set-rev5-o2-backend-1";
const settings = path.join(here, "real.settings");
const word = (letter) => letter.repeat(40);
let erasing = "off";
const writeSettings = () => writeFileSync(settings, Object.entries({
  YAARIAN_BACKEND_IMAGE: "yaarian-backend:t051-h9a", YAARIAN_DB_ADMIN_PASSWORD: word("a"), YAARIAN_DB_PASSWORD: word("b"),
  YAARIAN_PG_PORT: 57500, YAARIAN_REDIS_PORT: 57501, PORT: 57502, LIVEKIT_WEBHOOK_PORT: 57503, DEPLOY_ENV: "staging",
  DISCOVERY_CURSOR_SECRET: word("c"), CONSENT_ERA: 1, INVITATION_REQUIRED: true, FRIEND_CALLS_ENABLED: false, ERASING: erasing,
  MIN_CLIENT_VERSION: "0.1.0", LIVEKIT_URL: "wss://livekit.example.invalid", LIVEKIT_API_KEY: "word", LIVEKIT_API_SECRET: word("d"),
  LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_ROOM_SCOPE: "exclusive",
}).map(([name, value]) => `${name}=${value}\n`).join(""), { mode: 0o600 });

const base = { PATH: process.env.PATH, HOME: process.env.HOME };
function exec(command, args, env = {}, options = {}) {
  const child = spawn(command, args, { env: { ...base, ...env }, ...options });
  let out = "", err = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { err += chunk; });
  return { child, done: new Promise((resolve) => child.on("close", (code, signal) => resolve({ code: code ?? signal, out, err }))) };
}
const docker = (...args) => exec("docker", args).done;
const compose = (...args) => exec("docker", ["compose", "-p", P, "--env-file", settings, "-f", path.join(server, "docker-compose.yml"),
  "-f", path.join(server, "docker-compose.try.yml"), ...args], { YAARIAN_SERVER_ENV: settings }).done;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const calls = [];
const service = createServer((request, response) => { calls.push(request.url); response.writeHead(200).end(); }).listen(57510, "127.0.0.1");
await once(service, "listening");
const lookEnv = { YAARIAN_LOOK_PROJECT: P, YAARIAN_LOOK_PORT: "57502", YAARIAN_LOOK_WELL_URL: "http://127.0.0.1:57510/well",
  YAARIAN_LOOK_URGENT_URL: "http://127.0.0.1:57510/urgent", YAARIAN_LOOK_ERASING_URL: "http://127.0.0.1:57510/erasing" };
const t0 = Date.now();
const clock = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s`;
async function look(name) {
  calls.length = 0;
  const began = Date.now();
  const { code, out, err } = await exec("bash", [LOOK], lookEnv).done;
  const bad = out.split("\n").filter((line) => line.endsWith("not ok")).map((line) => line.slice(0, -7));
  console.log(`${clock()}  ${name}: exit ${code} in ${((Date.now() - began) / 1000).toFixed(1)} s, called ${[...calls].sort().join(" ") || "-"}, not ok: ${bad.join(" ") || "-"}${err ? " STDERR" : ""}`);
  return { code, bad };
}
async function until(name, wanted, limitSeconds, every = 5) {
  const began = Date.now();
  for (;;) {
    const got = await look(name);
    if (wanted(got)) return console.log(`        reached after ${((Date.now() - began) / 1000).toFixed(0)} s`);
    if (Date.now() - began > limitSeconds * 1000) return console.log(`        NOT reached in ${limitSeconds} s`);
    await pause(every * 1000);
  }
}
const words = async () => {
  const { out, err } = await docker("logs", `${P}-backend-1`);
  const count = {};
  for (const line of `${out}${err}`.split("\n")) {
    const found = /"error":"(\w+)"/.exec(line)?.[1] ?? (/^\w+$/.test(line) ? line : undefined);
    if (found) count[found] = (count[found] ?? 0) + 1;
  }
  console.log(`        the server's words so far: ${JSON.stringify(count)}`);
};
const facts = async () => {
  for (const name of ["postgres", "redis", "backend"]) {
    const { out } = await docker("inspect", "-f", "{{.State.Status}} {{.State.Health.Status}} restarts={{.RestartCount}}", `${P}-${name}-1`);
    console.log(`        ${name}: ${out.trim()}`);
  }
};
const memory = async () => {
  const { out } = await docker("inspect", "-f", "{{.Id}}", `${P}-backend-1`);
  const folder = `/sys/fs/cgroup/system.slice/docker-${out.trim()}.scope`;
  try {
    const mb = (file) => (Number(readFileSync(path.join(folder, file), "utf8")) / 1048576).toFixed(0);
    const kills = /oom_kill (\d+)/.exec(readFileSync(path.join(folder, "memory.events"), "utf8"))?.[1];
    console.log(`        server's container: now ${mb("memory.current")} MB, highest ${mb("memory.peak")} MB, oom_kill ${kills}`);
  } catch (error) { console.log(`        memory not readable: ${error.code}`); }
};
const inside = async (name) => {
  const { out } = await docker("top", `${P}-backend-1`, "-o", "pid,stat,args");
  console.log(`        inside the server's container, ${name}:\n${out.trim().split("\n").map((line) => `          ${line}`).join("\n")}`);
};
const hostPid = async () => Number((await docker("inspect", "-f", "{{.State.Pid}}", `${P}-backend-1`)).out);
const up = async () => { const got = await compose("up", "-d", "--wait", "--wait-timeout", "120", "--pull", "never"); console.log(`${clock()}  up: exit ${got.code}${got.code ? ` ${got.err.slice(-600)}` : ""}`); return got.code === 0; };

// The database lies in memory, so a stop of the container empties it. Here Postgres crashes and recovers in place.
async function crash() {
  await look("before");
  console.log("== Postgres: one of its processes is killed, it ends every connection and recovers by itself");
  await docker("exec", `${P}-postgres-1`, "sh", "-c", "kill -9 $(psql -X -A -t -U postgres -c \"SELECT pid FROM pg_stat_activity WHERE usename = 'yaarian_server' LIMIT 1\")");
  await look("at once");
  await pause(10_000);
  await look("10 s later");
  await facts(); await words();
  await until("after the crash", ({ code }) => code === 0, 20, 10);
  await words();
  console.log("== Postgres hangs (paused)");
  await docker("pause", `${P}-postgres-1`);
  await look("Postgres paused, at once");
  await pause(20_000);
  await look("Postgres paused, 20 s later");
  await inside("while Postgres hangs");
  await docker("unpause", `${P}-postgres-1`);
}

async function main() {
  writeSettings();
  if (!await up()) return;
  if (process.argv[2] === "crash") return crash();
  console.log("== 1. all well");
  await memory();
  await look("all well");
  await memory();
  await inside("after a look");

  console.log("== 2. the job killed outright in the middle, then the next minute's job");
  const cut = exec("bash", [LOOK], lookEnv, { detached: true });
  await pause(400);
  cut.child.kill("SIGKILL");
  await look("at once after the kill");
  await pause(3000);
  await look("3 s later");
  await inside("after a killed job");

  console.log("== 3. an ordinary restart of the server (compose restart backend)");
  const restart = compose("restart", "backend");
  await pause(500);
  await look("during the restart");
  await restart;
  await until("after the restart", ({ code }) => code === 0, 60, 3);
  await facts(); await words();

  console.log("== 4. Postgres stopped, then started");
  await compose("stop", "postgres");
  await look("Postgres stopped, at once");
  await pause(20_000);
  await look("Postgres stopped, 20 s later");
  await compose("start", "postgres");
  await until("Postgres started", ({ bad }) => !bad.some((name) => name !== "log" && name !== "call_well"), 90);
  await facts(); await words();

  console.log("== 5. ERASING=all, then the line of the erasing loop is missing");
  erasing = "all"; writeSettings(); await up();
  await look("ERASING=all");
  await docker("exec", `${P}-postgres-1`, "psql", "-q", "-U", "postgres", "-d", "yaarian", "-c", "DELETE FROM erase_line");
  await look("no erase line");
  erasing = "chats"; writeSettings(); await up();
  await look("ERASING=chats, still no line");
  await docker("exec", `${P}-postgres-1`, "psql", "-q", "-U", "postgres", "-d", "yaarian", "-c", "INSERT INTO erase_line (id, line) VALUES (1, now())");
  await look("ERASING=chats, the line is back");

  console.log("== 6. the server killed, Docker starts it again");
  const pid = await hostPid();
  try { process.kill(pid, "SIGKILL"); console.log("        killed from the host"); }
  catch (error) { console.log(`        not from the host (${error.code}): TERM to process 1 inside`); await docker("exec", `${P}-backend-1`, "node", "-e", "process.kill(1,'SIGTERM')"); }
  await look("at once after the kill");
  await until("after the kill", ({ bad }) => bad.join(" ") === "restarts call_well" || bad.length === 0, 60, 3);
  await facts(); await memory();

  console.log("== 7. the server paused (it answers nothing)");
  await docker("pause", `${P}-backend-1`);
  await look("server paused");
  await docker("unpause", `${P}-backend-1`);
  await pause(3000);
  await inside("after the pause");

  console.log("== 8. how long docker logs takes with full log files (5 files of 10 MB), all within ten minutes");
  await docker("run", "-d", "--pull", "never", "--name", BIG, "--network", "none", "--log-driver", "json-file", "--log-opt", "max-size=10m",
    "--log-opt", "max-file=5", "--entrypoint", "sh", "postgres:16.16-alpine", "-c",
    `yes '{"method":"GET","route":"/v1/discovery","status":200,"duration":12.34}' | head -n 600000; exec sleep 3000`);
  await pause(15_000);
  for (let i = 0; i < 3; i++) {
    const began = Date.now();
    const { out } = await docker("logs", "--since", "10m", BIG);
    console.log(`        docker logs: ${out.split("\n").length - 1} lines, ${(out.length / 1048576).toFixed(0)} MB in ${((Date.now() - began) / 1000).toFixed(2)} s`);
  }
}

try { await main(); } catch (error) { console.log(`DRIVER FAILED ${error.stack}`); } finally {
  await docker("rm", "-f", BIG);
  const down = await compose("down", "--remove-orphans");
  console.log(`${clock()}  down: exit ${down.code}`);
  unlinkSync(settings);
  service.closeAllConnections(); service.close();
}
