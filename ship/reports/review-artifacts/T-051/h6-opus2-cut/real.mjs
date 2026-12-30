// The real set in memory under project yaarian-set-rev10-o-h6, ports 57500 to 57503. Usage: node real.mjs <step> [<step> ...]
// Adapted from h6-opus1/real.mjs (five tags, a second container made by hand, rows).
//   up | down | facts | sleep:<ms> | untagall        Postgres and Redis; all of this project; what is there; the five tags away
//   deploy:<tag> | back | status                     the script (a copy with the project name changed)
//   cut:<signal>:<text>:<ms>:<command[:tag]>         wait for <text>, then <ms>, then signal its group
//   server:<args with ,>  docker:<args with ,>       the README's `server`; a plain docker call
//   second:<tag>    a second backend container, as a cut `up` leaves it (created, with Compose's labels)
//   rows | count    some rows in the database; count them     strange    odd paths, short settings, almost no environment
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const P = "yaarian-set-rev10-o-h6";
const FILE = at("set/server.env");
const ENV = { PATH: process.env.PATH, HOME: process.env.HOME };
const t0 = Date.now();
const log = (...words) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}]`, ...words);
const docker = (...args) => {
  const r = spawnSync("docker", args, { env: { ...ENV, YAARIAN_SERVER_ENV: FILE }, encoding: "utf8", timeout: 120_000 });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};
const compose = (...args) => docker("compose", "-p", P, "--env-file", FILE, "-f", at("set/docker-compose.yml"),
  "-f", at("set/docker-compose.try.yml"), ...args);
const sql = (text) => compose("exec", "-T", "postgres", "psql", "-X", "-At", "-U", "yaarian_server", "-d", "yaarian", "-c", text);
const script = (command) => {
  const child = spawn("bash", [at("set/yaarian.sh"), FILE, ...command.split(":")], { env: ENV, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const run = { child, out: "" };
  for (const s of [child.stdout, child.stderr]) s.on("data", (c) => (run.out += `${((Date.now() - t0) / 1000).toFixed(1)}| ${c}`));
  run.done = new Promise((r) => child.on("close", (code) => r(code)));
  return run;
};
const show = (title, text, code) => {
  if (text.includes("onlyatry")) log("LEAK: a settings value was printed");
  log(`$ ${title} -> ${code}\n    ${text.trim().replaceAll("\n", "\n    ")}`);
};
const boxes = () => docker("ps", "-a", "--filter", `label=com.docker.compose.project=${P}`, "--filter", "label=com.docker.compose.service=backend",
  "--format", "{{.Names}} {{.Image}} {{.Status}}").out;

for (const step of process.argv.slice(2)) {
  const [verb, ...rest] = step.split(":");
  if (verb === "up") { const r = compose("up", "-d", "--wait", "--pull", "never", "postgres", "redis"); log("up", r.code, r.code ? r.err : ""); }
  else if (verb === "down") { const r = compose("down"); log("down", r.code, r.code ? r.err : ""); }
  else if (verb === "server") { const r = compose(...rest.join(":").split(",")); show(`server ${rest.join(":")}`, `${r.out}\n${r.err}`, r.code); }
  else if (verb === "docker") { const r = docker(...rest.join(":").split(",")); show(`docker ${rest.join(":")}`, `${r.out}\n${r.err}`, r.code); }
  else if (["deploy", "back", "status"].includes(verb)) { const r = script(step); const code = await r.done; show(step, r.out, code); }
  else if (verb === "cut") {
    const [signal, text, ms, ...command] = rest;
    const r = script(command.join(":"));
    let over = false;
    void r.done.then(() => (over = true));
    while (!r.out.includes(text) && !over) await sleep(10);
    await sleep(Number(ms));
    if (over) log("too late: it had ended"); else process.kill(-r.child.pid, signal);
    show(`${command.join(":")} CUT by ${signal} ${ms} ms after "${text}"`, r.out, await r.done);
  } else if (verb === "second") {
    const first = compose("ps", "-a", "-q", "backend").out.split("\n")[0];
    const labels = JSON.parse(docker("inspect", first, "--format", "{{json .Config.Labels}}").out);
    const flags = Object.entries(labels).filter(([k]) => k.startsWith("com.docker.compose.")).flatMap(([k, v]) => ["--label", `${k}=${v}`]);
    const r = docker("create", "--pull", "never", "--name", `${P}-second`, "--network", "none", ...flags, `yaarian-backend:${rest.join(":")}`);
    log("second container made", r.code, r.code ? r.err : "");
  } else if (verb === "rows") {
    // One row in each table that takes a plain one, and a thousand in a table of our own beside them.
    const r = sql("CREATE TABLE rev_rows AS SELECT g AS id, repeat('x', 200) AS body FROM generate_series(1, 200000) g; SELECT count(*) FROM rev_rows");
    log("rows", r.code, r.out, r.err);
  } else if (verb === "count") {
    log("count", sql("SELECT (SELECT count(*) FROM rev_rows), (SELECT count(*) FROM schema_migrations)").out);
  } else if (verb === "sleep") await sleep(Number(rest[0]));
  else if (verb === "untagall") for (const t of ["live", "ready", "previous", "pending-deploy", "pending-back"]) log("untag", t, docker("rmi", `${P}:${t}`).code);
  else if (verb === "facts") {
    const beyond = sql("SELECT string_agg(filename, ' ') FROM schema_migrations WHERE filename > '047_z'").out;
    const all = docker("image", "ls", "--no-trunc", "--format", "{{.Repository}}:{{.Tag}} {{.ID}}").out.split("\n").map((l) => l.split(" "));
    const tags = all.filter(([n]) => n.startsWith(`${P}:`)).map(([n, i]) => `${n.split(":")[1]}=${all.filter(([m, j]) => j === i && m.startsWith("yaarian-backend:")).map(([m]) => m.split(":")[1]).join("/") || i.slice(7, 19)}`);
    log(`FACTS backend: ${boxes() || "none"}\n    database beyond 047: ${beyond || "-"}\n    tags: ${tags.sort().join(" ")}`);
  } else if (verb === "hold") { // hold:<seconds>  somebody else holds the migration lock, as an abandoned statement does
    spawn("docker", ["compose", "-p", P, "--env-file", FILE, "-f", at("set/docker-compose.yml"), "-f", at("set/docker-compose.try.yml"), "exec", "-T",
      "postgres", "psql", "-X", "-At", "-U", "yaarian_server", "-d", "yaarian", "-c", `SELECT pg_advisory_lock(786195022), pg_sleep(${rest[0]})`],
    { env: { ...ENV, YAARIAN_SERVER_ENV: FILE }, stdio: "ignore" });
    await sleep(1000);
    log("migration lock held for", rest[0], "s");
  } else if (verb === "otherimage") { // the settings file names an image itself, not :live
    writeFileSync(at("set/other.env"), readFileSync(FILE, "utf8").replace(`${P}:live`, `yaarian-backend:${rest.join(":")}`), { mode: 0o600 });
    for (const command of ["status", "back"]) {
      const r = spawnSync("bash", [at("set/yaarian.sh"), at("set/other.env"), command], { encoding: "utf8", env: ENV });
      show(`${command}, settings name yaarian-backend:${rest.join(":")}`, r.stdout + r.stderr, r.status);
    }
  } else if (verb === "strange") {
    const tryOut = (title, args, options) => {
      const r = spawnSync("bash", args, { encoding: "utf8", timeout: 120_000, env: ENV, ...options });
      show(title, r.stdout + r.stderr, r.status);
    };
    tryOut("relative script and settings", ["yaarian.sh", "server.env", "status"], { cwd: at("set/") });
    tryOut("relative path with a blank, script by ../", ["../yaarian.sh", "my env", "status"], { cwd: at("set/a b/") });
    tryOut("only PATH", ["yaarian.sh", "server.env", "status"], { cwd: at("set/"), env: { PATH: process.env.PATH } });
    tryOut("a caller's DOCKER_HOST, COMPOSE_FILE and port", ["yaarian.sh", "server.env", "status"], { cwd: at("set/"),
      env: { ...ENV, DOCKER_HOST: "tcp://127.0.0.1:1", COMPOSE_FILE: "/none", YAARIAN_PG_PORT: "1" } });
    tryOut("--clean typed by a person", ["yaarian.sh", "--clean", "server.env", "status"], { cwd: at("set/") });
    tryOut("--clean alone", ["yaarian.sh", "--clean"], { cwd: at("set/") });
    tryOut("a setting missing", ["yaarian.sh", "short.env", "status"], { cwd: at("set/") });
    tryOut("a setting missing, back", ["yaarian.sh", "short.env", "back"], { cwd: at("set/") });
  } else throw new Error(`no such step: ${step}`);
}
