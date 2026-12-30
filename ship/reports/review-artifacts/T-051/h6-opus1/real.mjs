// The real set in memory under project yaarian-set-rev6-o. Usage: node real.mjs <step> [<step> ...]
//   up                     Postgres and Redis, waited for          down      containers and network of this project only
//   deploy:<tag> back status    the script (a copy with the project name changed)
//   server:<args with ,>   the README's `server`                   facts     containers, database migrations, tags
//   cut:<signal>:<text>:<ms>:<command[:tag]>   start the command, wait for <text> in its output, then <ms>, then signal its group
//   replace                an editor saves the settings file: new file, same name
//   bg:<command[:tag]>     start it and go on                      wait      wait for all started so
//   sleep:<ms>             untagall  removes this project's four tags
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, chmodSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const P = "yaarian-set-rev6-o";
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
const script = (command) => {
  const child = spawn("bash", [at("set/yaarian.sh"), FILE, ...command.split(":")], { env: ENV, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const run = { child, out: "" };
  for (const s of [child.stdout, child.stderr]) s.on("data", (c) => (run.out += c));
  run.done = new Promise((r) => child.on("close", (code) => r(code)));
  return run;
};
const show = (title, text, code) => log(`$ ${title} -> ${code}\n    ${text.trim().replaceAll("\n", "\n    ")}`);
const started = [];

for (const step of process.argv.slice(2)) {
  const [verb, ...rest] = step.split(":");
  if (verb === "up") { const r = compose("up", "-d", "--wait", "--pull", "never", "postgres", "redis"); log("up", r.code, r.code ? r.err : ""); }
  else if (verb === "down") { const r = compose("down"); log("down", r.code, r.code ? r.err : ""); }
  else if (verb === "server") { const r = compose(...rest.join(":").split(",")); show(`server ${rest.join(":")}`, `${r.out}\n${r.err}`, r.code); }
  else if (["deploy", "back", "status"].includes(verb)) { const r = script(step); show(step, "", ""); const code = await r.done; show(step, r.out, code); }
  else if (verb === "cut") {
    const [signal, text, ms, ...command] = rest;
    const r = script(command.join(":"));
    let over = false;
    void r.done.then(() => (over = true));
    while (!r.out.includes(text) && !over) await sleep(10);
    await sleep(Number(ms));
    if (over) log("too late: it had ended");
    else process.kill(-r.child.pid, signal);
    show(`${command.join(":")} CUT by ${signal} ${ms} ms after "${text}"`, r.out, await r.done);
  } else if (verb === "sweep") { // sweep:<signal>:<from>:<to>:<step>:<tag>  kills `deploy` at each moment after "starting"
    const [signal, from, to, by, tag] = rest;
    for (let ms = Number(from); ms <= Number(to); ms += Number(by)) {
      compose("stop", "-t", "2", "backend");
      const r = script(`deploy:${tag}`);
      while (!r.out.includes("starting") && r.child.exitCode === null) await sleep(5);
      await sleep(ms);
      try { process.kill(-r.child.pid, signal); } catch { log("too late"); }
      await r.done;
      await sleep(500);
      const boxes = docker("ps", "-a", "--filter", `label=com.docker.compose.project=${P}`, "--filter", "label=com.docker.compose.service=backend",
        "--format", "{{.Names}} {{.Status}}").out.split("\n");
      log(`${signal} at ${ms} ms: ${boxes.length} container(s): ${boxes.join(" ; ")}`);
      if (boxes.length > 1) { for (const c of ["status", `deploy:${tag}`, "back"]) { const s = script(c); show(c, s.out, await s.done); show(c, s.out, ""); } break; }
    }
  } else if (verb === "bg") { const r = script(rest.join(":")); started.push([rest.join(":"), r]); await sleep(50); }
  else if (verb === "wait") { for (const [name, r] of started.splice(0)) { const code = await r.done; show(`${name} (background)`, r.out, code); } }
  else if (verb === "until") { const r = started.at(-1)[1]; while (!r.out.includes(rest.join(":"))) await sleep(10); }
  else if (verb === "sleep") await sleep(Number(rest[0]));
  else if (verb === "replace") { copyFileSync(FILE, `${FILE}.new`); chmodSync(`${FILE}.new`, 0o600); renameSync(`${FILE}.new`, FILE); log("settings file replaced"); }
  else if (verb === "untagall") for (const t of ["live", "ready", "previous", "pending"]) { const r = docker("rmi", `${P}:${t}`); log("untag", t, r.code); }
  else if (verb === "facts") {
    const boxes = docker("ps", "-a", "--filter", `label=com.docker.compose.project=${P}`, "--filter", "label=com.docker.compose.service=backend",
      "--format", "{{.Names}} {{.Image}} {{.Status}}").out;
    const beyond = compose("exec", "-T", "postgres", "psql", "-X", "-At", "-U", "yaarian_server", "-d", "yaarian", "-c",
      "SELECT string_agg(filename, ' ') FROM schema_migrations WHERE filename > '047_z'").out;
    const all = docker("image", "ls", "--no-trunc", "--format", "{{.Repository}}:{{.Tag}} {{.ID}}").out.split("\n").map((l) => l.split(" "));
    const tags = all.filter(([n]) => n.startsWith(`${P}:`)).map(([n, i]) => `${n.split(":")[1]}=${all.filter(([m, j]) => j === i && m.startsWith("yaarian-backend:")).map(([m]) => m.split(":")[1]).join("/") || i.slice(7, 19)}`);
    log(`FACTS backend: ${boxes || "none"}\n    database beyond 047: ${beyond || "-"}\n    tags: ${tags.sort().join(" ")}`);
  } else throw new Error(`no such step: ${step}`);
}
