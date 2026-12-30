// look.sh of round 2 against the real set, in memory. Project yaarian-set-rev7-o1, ports 57600 to 57610.
// Everything it makes is removed at the end (down without -v; no volume is ever made). Both settings files go too.
import { spawn } from "node:child_process";
import { unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(here, "../../projects/yaarian/infra/server");
const P = "yaarian-set-rev7-o1";
const setFile = path.join(here, "real.settings"), lookFile = path.join(here, "look settings");
const word = (letter) => letter.repeat(40);
writeFileSync(setFile, Object.entries({
  YAARIAN_BACKEND_IMAGE: "yaarian-backend:t051-h9a", YAARIAN_DB_ADMIN_PASSWORD: word("a"), YAARIAN_DB_PASSWORD: word("b"),
  YAARIAN_PG_PORT: 57600, YAARIAN_REDIS_PORT: 57601, PORT: 57602, LIVEKIT_WEBHOOK_PORT: 57603, DEPLOY_ENV: "staging",
  DISCOVERY_CURSOR_SECRET: word("c"), CONSENT_ERA: 1, INVITATION_REQUIRED: true, FRIEND_CALLS_ENABLED: false, ERASING: "off",
  MIN_CLIENT_VERSION: "0.1.0", LIVEKIT_URL: "wss://livekit.example.invalid", LIVEKIT_API_KEY: "word", LIVEKIT_API_SECRET: word("d"),
  LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_ROOM_SCOPE: "exclusive",
}).map((pair) => `${pair.join("=")}\n`).join(""), { mode: 0o600 });
writeFileSync(lookFile, [`YAARIAN_LOOK_PROJECT=${P}`, "YAARIAN_LOOK_PORT=57602", ...["WELL", "URGENT", "ERASING"].map((name) =>
  `YAARIAN_LOOK_${name}_URL=http://127.0.0.1:57610/${name.toLowerCase()}`)].join("\n"), { mode: 0o600 });

const base = { PATH: process.env.PATH, HOME: process.env.HOME };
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
const sql = async (text) => {
  const got = await docker("exec", `${P}-postgres-1`, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "yaarian", "-c", text);
  if (got.code !== 0) throw new Error(`sql: ${got.err}`);
};
const calls = [];
const service = createServer((request, response) => { calls.push(`${request.method} ${request.url} [${Object.keys(request.headers)}]`); response.writeHead(200).end(); }).listen(57610, "127.0.0.1");
await once(service, "listening");
async function look(name, env = base, options = {}) {
  calls.length = 0;
  const began = Date.now();
  const { code, out, err } = await run("/usr/bin/bash", [path.join(server, "look.sh"), lookFile], env, options);
  const bad = out.split("\n").filter((line) => line.endsWith("not ok")).map((line) => line.slice(0, -7));
  console.log(`${name}: exit ${code} in ${((Date.now() - began) / 1000).toFixed(1)} s, called ${[...calls].sort().join(" ") || "-"}, not ok: ${bad.join(" ") || "-"}${err ? " STDERR" : ""}`);
}

try {
  const up = await compose("up", "-d", "--wait", "--wait-timeout", "120", "--pull", "never");
  console.log(`up: exit ${up.code} ${up.code ? up.err.slice(-500) : ""}`);
  await look("all well");
  // As systemd or cron starts it: PATH alone, no HOME, a session of its own, from /.
  await look("all well, PATH alone, own session", { PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" }, { detached: true, cwd: "/" });

  const [a, b] = ["acct_aaaaaaaaaaaaaaaaaaaaaaaa", "acct_bbbbbbbbbbbbbbbbbbbbbbbb"];
  await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('${a}','lookone','2026-12-16',true),('${b}','looktwo','2026-12-16',true)`);
  const report = (id, category) => sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
    VALUES ('rpt_${id.repeat(24)}','${a}','${b}','profile','${category}', now(), now() + interval '30 days')`);
  await report("a", "spam");
  await look("a report that is not urgent waits");
  await report("b", "self_harm");
  await look("an urgent report waits");
  await sql("UPDATE reports SET opened_at = now()");
  await look("the urgent report was opened");

  await docker("pause", `${P}-redis-1`);
  await look("Redis paused, at once");
  await new Promise((resolve) => setTimeout(resolve, 8_000));
  await look("Redis paused, 8 s later");
  await docker("unpause", `${P}-redis-1`);
  const top = await docker("top", `${P}-backend-1`, "-o", "pid,args");
  console.log(`inside the server's container at the end:\n${top.out}`);
} catch (error) { console.log(`DRIVER FAILED ${error.stack}`); } finally {
  const down = await compose("down", "--remove-orphans");
  console.log(`down: exit ${down.code}`);
  unlinkSync(setFile); unlinkSync(lookFile);
  service.closeAllConnections(); service.close();
}
