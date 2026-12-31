// The two real sets, their steps side by side. Usage: node real.mjs run | down
// ~x stands for the tag h6-rev13-o-x, @ for the set's project name. A settings value in any output is reported as LEAK.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const T = "h6-rev13-o-";
const BASE_ENV = { PATH: process.env.PATH, HOME: process.env.HOME };

function set(name) {
  const P = `yaarian-set-rev13-${name}`;
  const file = at(`${name}/server.env`);
  const lines = [];
  const full = (text) => text.replaceAll("~", T).replaceAll("@", P);
  const run = (command, args, env = {}) => new Promise((resolve) => {
    const child = spawn(command, args, { env: { ...BASE_ENV, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (out += c));
    const limit = setTimeout(() => child.kill("SIGKILL"), 240_000);
    child.on("close", (code) => (clearTimeout(limit), resolve({ code, out: out.includes("onlyatry") ? "LEAK: a settings value was printed" : out.trim() })));
  });
  const show = async (title, promise) => {
    const since = Date.now();
    const r = await promise;
    lines.push(`$ ${title} -> ${r.code} (${((Date.now() - since) / 1000).toFixed(1)} s)`, ...r.out.split("\n").map((l) => `    ${l}`));
    return r;
  };
  const compose = (...args) => run("docker", ["compose", "-p", P, "--env-file", file, "-f", at(`${name}/docker-compose.yml`), ...args], { YAARIAN_SERVER_ENV: file });
  // Tags of others are asked by `status` too; their lines are left out here.
  const mine = (out) => out.split("\n").filter((l) => !/^(first-test\S*|t051-h1d|t051-h1dr|t051-h3a|h6-rev13-a\S*): /.test(l)).join("\n");
  return {
    P, lines, compose,
    note: (text) => lines.push(`# ${text}`),
    server: (args) => show(`server ${full(args)}`, compose(...full(args).split(" "))),
    docker: (args) => show(`docker ${full(args)}`, run("docker", full(args).split(" "))),
    sql: (text) => show(`sql ${text}`, compose("exec", "-T", "postgres", "psql", "-X", "-At", "-U", "yaarian_server", "-d", "yaarian", "-c", text)),
    hold: (seconds) => show(`the migration lock is held for ${seconds} s`, compose("exec", "-d", "postgres", "psql", "-X", "-U", "yaarian_server", "-d", "yaarian",
      "-c", `SELECT pg_advisory_lock(786195022), pg_sleep(${seconds})`)),
    yaarian: (args) => show(full(args), run("bash", [at(`${name}/yaarian.sh`), file, ...full(args).split(" ")]).then((r) => ({ ...r, out: mine(r.out) }))),
    second: async (tag) => { // a container of the backend service that was made and never started
      const like = (await compose("ps", "-a", "-q", "backend")).out.split("\n")[0];
      const labels = JSON.parse((await run("docker", ["inspect", like, "--format", "{{json .Config.Labels}}"])).out);
      const flags = Object.entries(labels).filter(([k]) => k.startsWith("com.docker.compose.")).flatMap(([k, v]) => ["--label", `${k}=${v}`]);
      return show(`a second container of ${full(tag)}, made and not started`, run("docker", ["create", "--pull", "never", "--name", `${P}-second`,
        "--network", "none", ...flags, "--entrypoint", "true", `yaarian-backend:${full(tag)}`]));
    },
    facts: async () => {
      const boxes = await run("docker", ["ps", "-a", "--filter", `label=com.docker.compose.project=${P}`, "--filter", "label=com.docker.compose.service=backend", "--format", "{{.Names}} {{.Image}} {{.Status}}"]);
      const tags = await run("docker", ["image", "ls", "--format", "{{.Tag}}={{.ID}}", P]);
      lines.push(`    FACTS containers: ${boxes.out.replaceAll("\n", " | ") || "none"}; marks: ${tags.out.replaceAll("\n", " ") || "none"}`);
    },
  };
}

async function first() { // a failed deploy, a /readyz that hangs, the lock
  const s = set("o1");
  await s.server("up -d --wait --pull never postgres redis");
  await s.yaarian("deploy t051-h9a");
  s.note("a failed deploy that goes back by itself");
  await s.yaarian("deploy ~d");
  await s.facts();
  s.note("a /readyz that begins to hang while Docker still says healthy");
  await s.yaarian("deploy ~hang");
  await s.docker("kill -s USR2 @-backend-1");
  await Promise.all([s.yaarian("status")]);
  await s.yaarian("deploy t051-h9a");
  s.note("the lock is held: a running server is not waited for");
  await s.hold(20);
  await s.sql("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND granted");
  await s.yaarian("back t051-h9a");
  await s.server("stop backend");
  s.note("the lock is held, no server runs: 10 s, then not known, then database_not_asked");
  await s.hold(60);
  await sleep(500);
  await Promise.all([s.yaarian("status"), s.yaarian("deploy ~b")]);
  await s.facts();
  return s;
}

async function second() { // 1305, migration_changed by hand, an image without a commit, restarting
  const s = set("o2");
  await s.server("up -d --wait --pull never postgres redis");
  await s.yaarian("deploy t051-h9a");
  s.note("1305: the database has 048, and only a container that was never started has the file");
  await s.sql("CREATE TABLE try_y (id int)");
  await s.sql("INSERT INTO schema_migrations (filename) VALUES ('048_try.sql')");
  await s.second("~y");
  await s.yaarian("status");
  await s.yaarian("back ~b");
  await s.facts();
  s.note("the control: the same container is started once, then it counts");
  await s.docker("start @-second");
  await sleep(1000);
  await s.yaarian("back ~b");
  await s.facts();
  s.note("the README's way by hand after migration_changed: the other image is :live and in the stopped container");
  await s.yaarian("deploy ~y");
  const y = (await s.docker("image inspect yaarian-backend:~y --format {{.ID}}")).out.slice(7, 19);
  await s.yaarian("deploy ~m");
  await s.server("stop backend");
  await s.yaarian("deploy ~m");
  await s.docker(`rmi @:started-${y}`);
  await s.yaarian("deploy ~m");
  s.note("stopped, back to a real image here that says no commit: which files are named, and which it lacks");
  await s.yaarian("back t051-h1e");
  await s.docker("run --rm --pull never --network none --entrypoint sh yaarian-backend:t051-h1e -c ls\u00a0/app/services/backend/migrations|tail\u00a0-n\u00a01".replaceAll("\u00a0", "${IFS}"));
  await s.sql("SELECT string_agg(filename, ' ' ORDER BY filename) FROM schema_migrations WHERE filename > '040'");
  s.note("the chosen one restarts all the time: what status says and what `server up -d` does");
  await s.docker("tag yaarian-backend:~d @:live");
  await s.server("up -d --pull never backend");
  await sleep(6000);
  await s.yaarian("status");
  await s.server("up -d --pull never backend");
  await s.facts();
  return s;
}

if (process.argv[2] === "run") {
  for (const s of await Promise.all([first(), second()])) console.log(`===== ${s.P}\n${s.lines.join("\n")}`);
} else if (process.argv[2] === "lock") { // set o1 stands with its server stopped: `status` alone while the lock is held
  const s = set("o1");
  await s.hold(25);
  await sleep(500);
  await s.yaarian("status");
  await sleep(16_000);
  await s.yaarian("status");
  console.log(s.lines.join("\n"));
} else if (process.argv[2] === "down") {
  for (const name of ["o1", "o2"]) {
    const s = set(name);
    await s.docker("rm @-second");
    await s.server("down");
    const tags = (await s.docker("image ls --format {{.Repository}}:{{.Tag}} @")).out.split("\n").filter((t) => t.startsWith(`${s.P}:`));
    for (const tag of tags) await s.docker(`rmi ${tag}`);
    console.log(s.lines.join("\n"));
  }
  const s = set("o1");
  for (const name of ["b", "y", "m", "d", "hang"]) await s.docker(`rmi yaarian-backend:~${name}`);
  console.log(s.lines.join("\n"));
}
