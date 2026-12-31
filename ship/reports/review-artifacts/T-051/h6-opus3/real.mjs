// The real set under project yaarian-set-rev12-o. Usage: node real.mjs <step> [<step> ...]   (T = yaarian-backend:h6-rev12-o-)
//   up | down | facts | sleep:<ms>
//   deploy:<tag> | back:<tag> | status        the script; a tag that begins with ~ stands for h6-rev12-o-<rest>
//   server:<args with ,>   docker:<args with ,>   the README's `server`; plain docker. ~x in an argument as above, @ = the project
//   second:<tag>    a second backend container (created, with Compose's labels); second-run:<tag> the same, started and ended
//   inspect         state and health of every container of the set
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const P = "yaarian-set-rev12-o";
const T = "h6-rev12-o-";
const FILE = at("set/server.env");
const ENV = { PATH: process.env.PATH, HOME: process.env.HOME };
const full = (text) => text.replaceAll("~", T).replaceAll("@", P);
const run = (cmd, args, more = {}) => {
  const r = spawnSync(cmd, args, { env: { ...ENV, ...more }, encoding: "utf8", timeout: 400_000, stdio: ["ignore", "pipe", "pipe"] });
  const text = `${r.stdout}${r.stderr}`.trim();
  if (text.includes("onlyatry")) return { code: r.status, out: "LEAK: a settings value was printed" };
  return { code: r.status, out: text };
};
const docker = (...args) => run("docker", args);
const compose = (...args) => run("docker", ["compose", "-p", P, "--env-file", FILE, "-f", at("set/docker-compose.yml"), ...args], { YAARIAN_SERVER_ENV: FILE });
const sql = (text) => compose("exec", "-T", "postgres", "psql", "-X", "-At", "-U", "yaarian_server", "-d", "yaarian", "-c", text);
const show = (title, r, since) => console.log(`$ ${title} -> ${r.code} (${((Date.now() - since) / 1000).toFixed(1)} s)\n    ${r.out.replaceAll("\n", "\n    ")}`);

for (const step of process.argv.slice(2)) {
  const [verb, ...rest] = step.split(":");
  const arg = full(rest.join(":"));
  const since = Date.now();
  if (verb === "up") show("server up -d --wait postgres redis", compose("up", "-d", "--wait", "postgres", "redis"), since);
  else if (verb === "down") show("server down", compose("down"), since);
  else if (verb === "sleep") await sleep(Number(arg));
  else if (["deploy", "back", "status"].includes(verb)) show(`${verb} ${arg}`, run("bash", [at("set/yaarian.sh"), FILE, verb, ...(arg ? [arg] : [])]), since);
  else if (verb === "server") show(`server ${arg.replaceAll(",", " ")}`, compose(...arg.split(",")), since);
  else if (verb === "docker") show(`docker ${arg.replaceAll(",", " ")}`, docker(...arg.split(",")), since);
  else if (verb === "second" || verb === "second-run") {
    const like = compose("ps", "-a", "-q", "backend").out.split("\n")[0];
    const labels = JSON.parse(docker("inspect", like, "--format", "{{json .Config.Labels}}").out);
    const flags = Object.entries(labels).filter(([k]) => k.startsWith("com.docker.compose.")).flatMap(([k, v]) => ["--label", `${k}=${v}`]);
    const made = docker("create", "--pull", "never", "--name", `${P}-second`, "--network", "none", ...flags, "--entrypoint", "true", `yaarian-backend:${arg}`);
    show(`second container of ${arg}`, made, since);
    if (verb === "second-run") show("started and ended", docker("start", "-a", `${P}-second`), since);
  } else if (verb === "inspect") {
    for (const id of compose("ps", "-a", "-q").out.split("\n").filter(Boolean)) {
      console.log("   ", docker("inspect", id, "--format", "{{.Name}} {{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{end}} started={{.State.StartedAt}} restarts={{.RestartCount}}").out);
    }
  } else if (verb === "facts") {
    const rows = docker("image", "ls", "--no-trunc", "--format", "{{.Repository}}:{{.Tag}} {{.ID}}").out.split("\n").map((l) => l.split(" "));
    const names = (id) => rows.filter(([n, i]) => i === id && n.startsWith("yaarian-backend:")).map(([n]) => n.split(":")[1]).join("/") || id.slice(7, 19);
    const marks = rows.filter(([n]) => n.startsWith(`${P}:`)).map(([n, i]) => `${n.split(":")[1]}=${names(i)}`);
    const boxes = docker("ps", "-a", "--no-trunc", "--filter", `label=com.docker.compose.project=${P}`, "--filter", "label=com.docker.compose.service=backend", "--format", "{{.Names}} {{.Image}} {{.Status}}").out;
    console.log(`    FACTS containers: ${boxes || "none"}\n    marks: ${marks.sort().join(" ") || "none"}\n    beyond 047: ${sql("SELECT string_agg(filename, ' ') FROM schema_migrations WHERE filename > '047_z'").out}`);
  } else throw new Error(`no such step: ${step}`);
}
