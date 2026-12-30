// look.sh of round 3 against the real set, in memory. Project yaarian-set-rev9-o1, ports 57620 to 57630.
// Everything it makes is removed at the end (down without -v; no volume is ever made). Both settings files go too.
// Run from the root of the worktree: flock -w 7000 /tmp/yaarian-tests-a.lock node data/h9b-review3/real.mjs
import { spawn } from "node:child_process";
import { mkdirSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(here, "../../projects/yaarian/infra/server");
const P = "yaarian-set-rev9-o1";
const setFile = path.join(here, "real.settings"), lookFile = path.join(here, "look settings");
const gnu = path.join(here, "gnu"), gnuTimeout = path.join(gnu, "timeout");
const word = (letter) => letter.repeat(40);
writeFileSync(setFile, Object.entries({
  YAARIAN_BACKEND_IMAGE: "yaarian-backend:t051-h9a", YAARIAN_DB_ADMIN_PASSWORD: word("a"), YAARIAN_DB_PASSWORD: word("b"),
  YAARIAN_PG_PORT: 57620, YAARIAN_REDIS_PORT: 57621, PORT: 57622, LIVEKIT_WEBHOOK_PORT: 57623, DEPLOY_ENV: "staging",
  DISCOVERY_CURSOR_SECRET: word("c"), CONSENT_ERA: 1, INVITATION_REQUIRED: true, FRIEND_CALLS_ENABLED: false, ERASING: "off",
  MIN_CLIENT_VERSION: "0.1.0", LIVEKIT_URL: "wss://livekit.example.invalid", LIVEKIT_API_KEY: "word", LIVEKIT_API_SECRET: word("d"),
  LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_ROOM_SCOPE: "exclusive",
}).map((pair) => `${pair.join("=")}\n`).join(""), { mode: 0o600 });
writeFileSync(lookFile, [`YAARIAN_LOOK_PROJECT=${P}`, "YAARIAN_LOOK_PORT=57622", ...["WELL", "URGENT", "ERASING"].map((name) =>
  `YAARIAN_LOOK_${name}_URL=http://127.0.0.1:57630/${name.toLowerCase()}`)].join("\n"), { mode: 0o600 });
mkdirSync(gnu, { recursive: true });
writeFileSync(gnuTimeout, '#!/bin/sh\nexec /usr/bin/gnutimeout "$@"\n', { mode: 0o755 });

const base = { PATH: process.env.PATH, HOME: process.env.HOME };
const bare = { PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" }; // as systemd or cron starts it
function run(command, args, env = base, options = {}) {
  const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"], ...options });
  let out = "", err = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { err += chunk; });
  return new Promise((resolve) => child.on("close", (code, signal) => resolve({ code: code ?? signal, out, err })));
}
const docker = (...args) => run("docker", args);
const compose = (...args) => run("docker", ["compose", "-p", P, "--env-file", setFile, "-f", path.join(server, "docker-compose.yml"),
  "-f", path.join(server, "docker-compose.try.yml"), ...args], { ...base, YAARIAN_SERVER_ENV: setFile });
const calls = [];
const service = createServer((request, response) => {
  calls.push(`${request.method} ${request.url} [${Object.keys(request.headers)}]`);
  response.writeHead(200).end("fine");
}).listen(57630, "127.0.0.1");
await once(service, "listening");
async function look(name, env = base, options = {}) {
  calls.length = 0;
  const began = Date.now();
  const { code, out, err } = await run("/usr/bin/bash", [path.join(server, "look.sh"), lookFile], env, options);
  const lines = out.trim().split("\n");
  const bad = lines.filter((line) => line.endsWith("not ok")).map((line) => line.slice(0, -7));
  console.log(`${name}: exit ${code} in ${((Date.now() - began) / 1000).toFixed(1)} s, called ${[...calls].sort().join(" ") || "-"}, ${lines.length} lines, not ok: ${bad.join(" ") || "-"}${err ? " STDERR" : ""}`);
}

try {
  const up = await compose("up", "-d", "--wait", "--wait-timeout", "120", "--pull", "never");
  console.log(`up: exit ${up.code} ${up.code ? up.err.slice(-500) : ""}`);
  await look("all well");
  await look("all well, PATH alone, own session, from /", bare, { detached: true, cwd: "/" });
  await look("all well, GNU timeout", { ...base, PATH: `${gnu}:${base.PATH}` });
  console.log(`stop redis: exit ${(await docker("stop", `${P}-redis-1`)).code}`);
  await look("Redis stopped");
  const again = await compose("up", "-d", "--wait", "--wait-timeout", "60", "--pull", "never");
  console.log(`up again: exit ${again.code}`);
  await look("all well again");
  const top = await docker("top", `${P}-backend-1`, "-o", "pid,args");
  console.log(`inside the server's container at the end:\n${top.out}`);
} catch (error) { console.log(`DRIVER FAILED ${error.stack}`); } finally {
  const down = await compose("down", "--remove-orphans");
  console.log(`down: exit ${down.code}`);
  for (const file of [setFile, lookFile, gnuTimeout]) unlinkSync(file);
  rmdirSync(gnu);
  service.closeAllConnections(); service.close();
}
