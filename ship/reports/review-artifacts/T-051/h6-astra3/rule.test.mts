// infra/server/yaarian.sh against a pretended `docker`, first in PATH (T-051 H6). No container is started.
// Usage, from projects/yaarian: npx tsx scripts/server-command.test.ts
// The promises it holds: 1 never two servers, Postgres and Redis untouched; 2 no forbidden image is ever started;
// 3 "Nothing was changed" only when nothing was; 4 after cuts the same command ends the job; 5 `status` says what the
// command does; 6 limits, restarts, silence; 7 no settings value, one command at a time, the caller's shell.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/infra/server/yaarian.sh", import.meta.url));
const SCRATCH = fileURLToPath(new URL("./", import.meta.url));
const MARK = "MARKED-SETTINGS-VALUE";
const READY_SECONDS = 4;

// One state file beside it. `fault` = { n or step and skip, how: "fail" | "hang" | "slow" | "cut" }: `cut` does the call,
// then kills the script and everything it runs. At every `up` it judges the rule itself, into `bad` (promises 1 and 2).
const FAKE_DOCKER = `#!/usr/bin/env node
const fs = require("node:fs");
const path = __dirname + "/state.json";
const s = JSON.parse(fs.readFileSync(path));
let a = process.argv.slice(2);
if (a[0] === "compose") a = ["compose", ...a.slice(7)];
const step = a[0] === "compose" ? (a[1] === "exec" ? (a.includes("psql") ? "psql" : "readyz") : a[1])
  : a[0] === "image" ? "image-" + a[1] : a[0];
s.log.push(step);
const save = () => { fs.writeFileSync(path + process.pid, JSON.stringify(s)); fs.renameSync(path + process.pid, path); };
const due = s.fault && (s.fault.n ? s.fault.n === s.log.length : s.fault.step === step && !(s.fault.skip-- > 0));
const fault = due ? s.fault : undefined;
if (process.env.CALLERS_OWN) s.leaked = true;
save();
if (fault?.how === "fail") { console.error("${MARK}"); process.exit(1); }
if (fault?.how === "hang") { setInterval(() => {}, 1000); return; }
if (fault?.how === "slow") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, fault.ms);
const out = (text) => process.stdout.write(text + "\\n");
const last = a.at(-1);
const files = (image) => s.images[image].migrations;
const running = () => s.containers.find((c) => c.state === "running" || c.state === "restarting");
const judge = (x) => {
  const counting = [...new Set([...Object.entries(s.tags).filter(([t]) => t.startsWith("yaarian-server:")).map(([, i]) => i),
    ...s.containers.map((c) => c.image)])];
  const changed = Object.entries(files(x)).some(([f, text]) => counting.some((c) => (files(c)[f] ?? text) !== text));
  const lacks = s.db.filter((m) => !(m in files(x)));
  const no = lacks.some((m) => !counting.some((c) => m in files(c)) ||
    counting.some((c) => m in files(c) && files(c)[m].split("\\n")[0].replace(/\\r$/, "") !== "-- back: yes"));
  if (changed || no || (lacks.length && Object.keys(files(x)).some((f) => !s.db.includes(f)))) s.bad.push("forbidden " + x);
};
if (step === "image-ls") {
  if (a[2] === "-q") { if (s.tags[last]) out(s.tags[last]); }
  else for (const [tag, image] of Object.entries(s.tags)) if (tag.startsWith(last + ":")) out(tag.slice(last.length + 1) + " " + image);
} else if (step === "image-inspect") {
  const tags = Object.keys(s.tags).filter((tag) => s.tags[tag] === a[2]);
  out(a[4].startsWith("{{join") ? tags.join(" ") + "|" + s.images[a[2]].commit : s.images[a[2]].commit);
} else if (step === "tag") s.tags[a[2]] = s.tags[a[1]] ?? a[1];
else if (step === "rm") {
  if (running()?.id === a[1] || a.length !== 2) s.bad.push("rm " + a.join(" "));
  s.containers = s.containers.filter((c) => c.id !== a[1]);
} else if (step === "config") out("postgres:16\\nredis:7\\n" + s.configured);
else if (step === "ps") {
  if (last === "backend") for (const c of s.containers) out(c.id); else out(last);
} else if (step === "inspect") {
  const c = s.containers.find((one) => one.id === a[1]);
  out(c ? [c.image, c.state, c.health, c.restarts, c.since].join(" ") : s.health[a[1]] ?? "healthy");
} else if (step === "psql") {
  if (last.includes("SET lock_timeout") && last.includes("pg_advisory_xact_lock(786195022)")) {
    out(""); s.locked = true; if (s.held) s.db.push(s.held), delete s.held;
  }
  out(last.includes("to_regclass") ? "t" : s.db.join("\\n"));
} else if (step === "run") {
  const image = s.images[a.at(-3)];
  for (const [file, text] of Object.entries(image.migrations)) {
    const sum = image.unreadable === "bad" ? "" : require("node:crypto").createHash("sha256").update(text).digest("hex");
    out(file + " " + sum + " " + text.split("\\n")[0]);
  }
  if (image.unreadable === "fails") process.exitCode = 1;
} else if (step === "stop") {
  if (last !== "backend") s.bad.push("stop " + last);
  s.locked = false;
  for (const c of s.containers) if (!s.stubborn && c.state !== "created") c.state = "exited", c.health = "unhealthy";
} else if (step === "up") {
  const image = s.tags[s.configured];
  if (last !== "backend" || !a.includes("--no-deps")) s.bad.push("up " + a.join(" "));
  if (running()) s.bad.push("two servers");
  if (s.containers.length) s.bad.push("a container was left in place");
  if (!s.locked) s.bad.push("a start on a database not asked under the lock");
  judge(image);
  const one = s.images[image];
  s.containers = [{ id: "k" + s.log.length, image, since: "2026-12-30T10:00:00Z", state: one.broken ? "restarting" : "running",
    health: one.broken ? "starting" : "healthy", restarts: one.broken ? 3 : 0, ...one.left }];
  for (const file of Object.keys(one.migrations).sort()) {
    if (file === one.fails) break;
    if (!s.db.includes(file)) s.db.push(file);
  }
} else if (step === "readyz") {
  const c = running();
  process.exitCode = c && (s.images[c.image].answers ?? c.health === "healthy") ? 0 : 3;
}
save();
if (fault?.how === "cut") {
  const group = Number(fs.readFileSync("/proc/self/stat", "utf8").split(") ")[1].split(" ")[2]);
  process.kill(-group, "SIGKILL");
}
`;

const BASE = { "001_core.sql": "CREATE TABLE a();", "047_old.sql": "SELECT 1;" };
const YES = { "048_new.sql": "-- back: yes" };
const NO = { "048_new.sql": "-- back: no: run the steps" };
type Image = { migrations: Record<string, string>; broken?: boolean; fails?: string; answers?: boolean; left?: object;
  unreadable?: "fails" | "bad" };
// a, b: good. y, n, x: 048 with yes, no, no line. m: 048 changed. w: only 049. yw: y and 049. d: never ready. f, e: 048
// commits and 049 fails, with yes and no. u, h: cannot be read. slow: its first /readyz comes late.
const IMAGES: Record<string, Image> = Object.fromEntries(Object.entries({
  a: {}, b: {},
  y: { migrations: YES }, n: { migrations: NO }, x: { migrations: { "048_new.sql": "SELECT 1;" } },
  m: { migrations: { "048_new.sql": "-- back: yes\nchanged" } }, w: { migrations: { "049_other.sql": "-- back: yes" } },
  yw: { migrations: { ...YES, "049_other.sql": "-- back: yes" } },
  d: { broken: true },
  f: { broken: true, fails: "049_fails.sql", migrations: { ...YES, "049_fails.sql": "-- back: yes" } },
  r: { migrations: { "048_new.sql": "-- back: yes\r" } },
  t: { migrations: { "048_new.sql": "-- back: yes " } },
  e: { broken: true, fails: "049_fails.sql", migrations: { ...NO, "049_fails.sql": "-- back: no" } },
  u: { unreadable: "fails" }, h: { unreadable: "bad" },
}).map(([name, one]) => [name, { ...one, migrations: { ...BASE, ...(one as Partial<Image>).migrations } } as Image]));

// `has`: the images on this machine. `db`: the image whose migrations are applied.
type Setup = { has: string; live?: string; started?: string; runs?: string; db?: string; more?: object;
  images?: Record<string, Partial<Image>> };

const id = (name: string) => `sha256:${name}`;
const words = (text = "") => text.split(" ").filter(Boolean);
const container = (name: string, more: object = {}) =>
  ({ id: `k-${name}`, image: id(name), since: "2026-12-30T09:00:00Z", state: "running", health: "healthy", restarts: 0, ...more });
mkdirSync(SCRATCH, { recursive: true });
const root = mkdtempSync(join(SCRATCH, "command-"));
after(() => rmSync(root, { recursive: true, force: true }));

function stateOf(setup: Setup) {
  const tags: Record<string, string> = {};
  for (const name of words(setup.has)) tags[`yaarian-backend:${name}`] = id(name);
  for (const name of words(setup.started)) tags[`yaarian-server:started-${name}`] = id(name);
  if (setup.live) tags["yaarian-server:live"] = id(setup.live);
  const images = Object.fromEntries(Object.entries(IMAGES).map(([name, one], n) =>
    [id(name), { ...one, ...setup.images?.[name], commit: (n + 1).toString(16).padStart(2, "0").repeat(20) }]));
  return { tags, images, containers: setup.runs ? [container(setup.runs)] : [], db: Object.keys(IMAGES[setup.db ?? "a"]!.migrations),
    log: [] as string[], bad: [] as string[], health: {}, configured: "yaarian-server:live", ...setup.more };
}

function world(setup: Setup, state: object = stateOf(setup)) {
  const dir = mkdtempSync(join(root, "case-"));
  const file = (name: string, text: string, mode = 0o755) => writeFileSync(join(dir, name), text, { mode });
  file("docker", FAKE_DOCKER);
  const source = readFileSync(SCRIPT, "utf8");
  const script = join(dir, "yaarian.sh");
  assert.ok(source.includes("lock_dir=/run/lock\n") && source.includes("ready_seconds=60\n"));
  writeFileSync(script, source.replace("lock_dir=/run/lock\n", `lock_dir=${dir}\n`)
    .replace("ready_seconds=60\n", `ready_seconds=${READY_SECONDS}\n`));
  // No call gets longer than the number in `limit`; what was asked for is written down.
  file("timeout", '#!/bin/sh\nshift 3\necho "$*" >> "${0%/*}/calls"\nt=$1; shift\nl=$(cat "${0%/*}/limit")\n' +
    '[ "$t" -lt "$l" ] && l=$t\nexec /usr/bin/timeout --foreground -k 1 "$l" "$@"\n');
  file("limit", "20", 0o644);
  file("server.env", `SECRET=${MARK}\n`, 0o600);
  file("state.json", JSON.stringify(state), 0o644);
  const settings = join(dir, "server.env");
  const get = () => JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));
  const set = (more: object) => writeFileSync(join(dir, "state.json"), JSON.stringify({ ...get(), ...more }));
  const start = (args: string, env: Record<string, string> = {}) => {
    const child = spawn("bash", [script, settings, ...words(args)], { detached: true,
      env: { ...env, PATH: `${dir}:${process.env.PATH}`, HOME: dir } });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk));
    child.stderr.on("data", (chunk: Buffer) => (out += chunk));
    const limit = setTimeout(() => process.kill(-child.pid!, "SIGKILL"), 90_000);
    const done = new Promise<{ code: number | null; out: string }>((resolve) =>
      child.on("close", (code) => (clearTimeout(limit), resolve({ code, out }))));
    return { child, done };
  };
  // Every run is held to promises 1, 2, 3 and 7.
  const run = async (args: string, env?: Record<string, string>) => {
    const before = get().log.length;
    const result = await start(args, env).done;
    const calls: string[] = get().log.slice(before);
    assert.deepEqual(get().bad, [], `${args}: ${result.out}`);
    assert.ok(!result.out.includes(MARK), "a settings value was printed");
    if (/Nothing was changed/.test(result.out)) assert.ok(!calls.some((c) => ["tag", "rm", "stop", "up"].includes(c)), result.out);
    return { ...result, calls };
  };
  // "running live started": what serves, what is chosen, what was ever started.
  const now = () => {
    const s = get();
    const up = s.containers.filter((c: { state: string }) => c.state === "running" || c.state === "restarting");
    const marks = Object.keys(s.tags).flatMap((t) => (t.startsWith("yaarian-server:started-") ? [t.split("started-")[1]] : []));
    const short = (image?: string) => image?.slice(7) ?? "-";
    return `${short(up[0]?.image)} ${short(s.tags["yaarian-server:live"])} ${marks.sort().join(",") || "-"}`;
  };
  return { dir, settings, get, set, start, run, now };
}

async function pool<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await work(queue.shift()!); }));
}

// Promise 5: every line of `status` is what `deploy` and `back` then do, on a copy of the same state.
async function promised(setup: Setup, state: object) {
  const seen = await world(setup, state).run("status");
  assert.equal(seen.code, /not known/.test(seen.out) ? 1 : 0, seen.out);
  const refused = /deploy and back are refused now: (\w+)/.exec(seen.out)?.[1];
  for (const name of words(setup.has)) {
    const said = new RegExp(`^${name}: (deploy|back|refused: (\\w+)|not known)`, "m").exec(seen.out);
    if (refused) assert.equal(said, null, seen.out);
    else assert.ok(said, `no line for ${name}: ${seen.out}`);
    for (const command of ["deploy", "back"]) {
      const did = await world(setup, state).run(`${command} ${name}`);
      const where = `status: ${said?.[0] ?? refused}; ${command} ${name}: ${did.out}`;
      const word = refused ?? said![2];
      if (word) assert.match(did.out, new RegExp(`fault: ${word}\\b`), where);
      else if (said![1] === "not known") assert.equal(did.code, 1, where);
      else if (command === "back" || said![1] === "deploy") assert.doesNotMatch(did.out, /fault:/, where);
      else assert.match(did.out, /fault: migration_missing_in_image\b.*`back /, where);
    }
  }
}

const B: Setup = { has: "a b", live: "b", started: "a b", runs: "b" };
const Y: Setup = { has: "a y", live: "y", started: "a y", runs: "y", db: "y" };
const with48 = (name: string, has = `a ${name}`): Setup => ({ has, live: name, started: `a ${name}`, runs: name, db: name });
// state, command, exit, what it says, "running live started" afterwards
const ROWS: [string, Setup, string, number, RegExp, string][] = [
  ["a new version", { has: "a b", live: "a", started: "a", runs: "a" }, "deploy b", 0, /ready: b/, "b b a,b"],
  ["the first one", { has: "a" }, "deploy a", 0, /ready: a/, "a a a"],
  ["a server started by hand gets its mark before it is removed", { has: "a b", live: "a", runs: "a" }, "deploy b", 0,
    /ready: b/, "b b a,b"],
  [":live chosen by hand keeps its mark when it is moved", { has: "a b y", live: "y" }, "deploy b", 0, /ready: b/, "b b b,y"],
  ["what serves already", B, "deploy b", 0, /running already\n$/, "b b a,b"],
  ["what serves, but :live says another", { ...B, live: "a", started: "b" }, "back b", 0, /running already; it is the chosen one now/, "b b a,b"],
  ["a second container is cleaned away", { ...B, more: { containers: [container("b"), container("a",
    { state: "exited", id: "second" })] } }, "deploy b", 0, /ready: b/, "b b a,b"],
  ["a container that was never started gives no mark", { has: "a b y", live: "a", started: "a", more: { containers:
    [container("y", { state: "created", health: "none", since: "0001-01-01T00:00:00Z" })] } }, "deploy b", 0, /ready: b/, "b b a,b"],
  ["a new migration", { has: "a y", live: "a", started: "a", runs: "a" }, "deploy y", 0, /ready: y/, "y y a,y"],
  ["back past `yes`", Y, "back a", 0, /ready: a/, "a a a,y"],
  ["back past `no`", with48("n"), "back a", 1, /fault: migration_no_back: 048_new.sql of n .*-- back: no: run/, "n n a,n"],
  ["back past no line", with48("x"), "back a", 1, /fault: migration_no_back: .*no `-- back:` line/, "x x a,x"],
  ["back past a file that no started image has", { ...B, db: "y" }, "back a", 1, /fault: migration_unknown: 048_new.sql/, "b b a,b"],
  ["deploy without a migration names back", Y, "deploy a", 1, /fault: migration_missing_in_image: .*`back a`/, "y y a,y"],
  ["deploy without a migration, back refused too", with48("n"), "deploy a", 1, /fault: migration_no_back/, "n n a,n"],
  ["a changed migration that is applied", { ...Y, has: "a y m" }, "deploy m", 1,
    /fault: migration_changed: 048_new.sql differs between m .* and y .*needs a new file name/, "y y a,y"],
  ["a changed migration that is not applied", { ...B, has: "a b y m", started: "a b y" }, "deploy m", 1,
    /fault: migration_changed: .*new file name/, "b b a,b,y"],
  ["no mixed line", { ...Y, has: "a y w" }, "back w", 1, /fault: migration_mixed: .*048_new.sql.*049_other.sql/, "y y a,y"],
  ["more migrations on top", { ...Y, has: "a y yw" }, "deploy yw", 0, /ready: yw/, "yw yw a,y,yw"],
  ["back by name to what has every migration", Y, "back y", 0, /running already/, "y y a,y"],
  ["both files that say `no` are named", with48("e", "a e"), "back a", 1, /048_new.sql of e .*049_fails.sql of e /, "e e a,e"],
  ["a first line that ends like a Windows line", with48("r"), "back a", 0, /ready: a/, "a a a,r"],
  ["a blank after `yes` is not `yes`", with48("t"), "back a", 1, /fault: migration_no_back/, "t t a,t"],
  ["the running container is not the first one", { has: "a b d", live: "b", started: "a b", more: { containers:
    [container("a", { state: "exited" }), container("b")] } }, "deploy d", 1, /Back in service: b/, "b b a,b,d"],
  ["a paused server that does not stop", { ...B, more: { stubborn: true, containers: [container("b", { state: "paused" })] } },
    "deploy a", 1, /fault: old_server_not_stopped/, "- b a,b"],
  ["only a container started by hand says `yes`", { has: "a y", runs: "y", db: "y" }, "back a", 0, /ready: a/, "a a a,y"],
  ["only :live, set by hand, says `yes`", { has: "a y", live: "y", db: "y" }, "back a", 0, /ready: a/, "a a a,y"],
  ["what starts is not the image asked for", { ...B, images: { a: { left: { image: "sha256:b" } } } }, "deploy a", 1,
    /Back in service: b/, "b b a,b"],
  ["what was not in service is no way back", { has: "a d", live: "a", started: "a", more: { containers:
    [container("a", { health: "unhealthy" })] } }, "deploy d", 1, /left stopped. `status`/, "- d a,d"],
  ["never ready: back by itself", { has: "a d", live: "a", started: "a", runs: "a" }, "deploy d", 1,
    /not deployed. Back in service: a/, "a a a,d"],
  ["never ready, and nothing served before", { has: "d" }, "deploy d", 1, /left stopped. `status`/, "- d d"],
  ["a migration with `yes` committed: back by itself", { has: "a f", live: "a", started: "a", runs: "a" }, "deploy f", 1,
    /Back in service: a/, "a a a,f"],
  ["a migration with `no` committed: left stopped", { has: "a e", live: "a", started: "a", runs: "a" }, "deploy e", 1,
    /no way back: migration_no_back.*\n.*left stopped/, "- e a,e"],
  ["a `back` that is never ready", { has: "a d", live: "a", started: "a", runs: "a" }, "back d", 1,
    /not deployed. Back in service: a/, "a a a,d"],
  ["restarts of the old server do not count", { has: "a d", live: "a", started: "a", more: { containers:
    [container("a", { restarts: 7 })] } }, "deploy d", 1, /Back in service: a/, "a a a,d"],
  ["three restarts of the new one", { ...B, images: { a: { left: { restarts: 3 } } } }, "deploy a", 1, /Back in service: b/,
    "b b a,b"],
  ["running but not healthy", { ...B, images: { a: { left: { health: "starting" }, answers: true } } }, "deploy a", 1,
    /Back in service: b/, "b b a,b"],
  ["healthy but /readyz says no", { ...B, images: { a: { answers: false } } }, "deploy a", 1, /Back in service: b/, "b b a,b"],
  ["a migration that commits while the server stops", { ...B, has: "a b y", started: "b y", more: { held: "048_new.sql" } },
    "deploy a", 1, /fault: migration_missing_in_image.*left stopped/, "- b b,y"],
  ["an image that cannot be read", { ...B, has: "a b u" }, "deploy u", 1, /fault: image_not_read: u .*Nothing was changed/,
    "b b a,b"],
  ["a checksum that fails", { ...B, has: "a b h" }, "deploy h", 1, /fault: image_not_read: h /, "b b a,b"],
  ["a started image that cannot be read", { ...B, has: "a b u", started: "a b u" }, "deploy a", 1, /fault: image_not_read: u /,
    "b b a,b,u"],
  ["settings that name another image", { ...B, more: { configured: "yaarian-backend:a" } }, "deploy a", 1,
    /fault: settings_image_not_live/, "b b a,b"],
  ["Postgres not healthy", { ...B, more: { health: { postgres: "unhealthy" } } }, "deploy a", 1, /fault: postgres_not_healthy/,
    "b b a,b"],
  ["Redis never started", { ...B, more: { health: { redis: "none" } } }, "back a", 1, /fault: redis_not_healthy/, "b b a,b"],
  ["a server that does not stop", { ...B, more: { stubborn: true } }, "deploy a", 1, /fault: old_server_not_stopped/, "b b a,b"],
  ["an image that is not here", B, "back zz", 1, /fault: image_missing/, "b b a,b"],
];

// Extra cases using the unchanged fake, appended by probes.py in place of the stock tests.
async function checkStatus(setup: Setup, match: RegExp) {
  const {code,out,calls} = await world(setup).run("status");
  console.log(JSON.stringify({code,out,calls}));
  assert.equal(code,1,out);
  assert.match(out,match);
}
it("1300 Redis inspect fails when postgres is already unhealthy", async () => {
  await checkStatus({...B, more:{health:{postgres:"unhealthy"},fault:{n:6,how:"fail"}}}, /redis: not known/);
});
it("1301 running image name lookup fails", async () => {
  await checkStatus({...B,more:{fault:{n:9,how:"fail"}}}, /server: .*not known/);
});
it("1301 refusal explanation cannot look up the image", async () => {
  await checkStatus({...with48("n"),more:{fault:{n:19,how:"fail"}}}, /not known/);
});
it("1302 a chosen tag the settings do not select", async () => {
  const {out} = await world({...B,live:"a",more:{configured:"yaarian-backend:b"}}).run("status");
  console.log(out);
  assert.doesNotMatch(out,/would start the chosen one/);
});
it("1303 silent output for a successful Redis inspection", async () => {
  const at = world(B);
  const fake=join(at.dir,"docker");
  writeFileSync(fake, FAKE_DOCKER.replace('const c = s.containers.find', 'if (a[1] === "redis") process.exit(0); const c = s.containers.find'));
  const {code,out}=await at.run("status");
  console.log(code,out);
  assert.equal(code,1);
  assert.match(out,/redis: not known/);
});
it("1304 every second cut is reached", async () => {
  const setup={ has: "a b y yw", live: "a", started: "a", runs: "a" };
  const command="deploy y";
  const clean=await world(setup).run(command);
  const calls=clean.calls.length;
  const n=clean.calls.indexOf("up")+1;
  for(let i=n;i<=calls;i++){
    const at = world({...setup,more:{fault:{n:i,how:"cut"}}});
    assert.equal((await at.run(command)).code,null);
    const next=1+((i*7)%calls);
    at.set({ fault: { n: at.get().log.length + next, how: "cut" } });
    const second=await at.run(command);
    console.log({i,next,got:second.calls.length,result:second.code});
    assert.equal(second.code,null);
  }
});
// Append to the unchanged fake through stateOf, world and the image fixtures.
// A damaged image's mark was removed (README 33). Only the database has 048.
// A manual up for y was cut after create. A second manual change selected a
// and was cut before up. No command has ever started y.
const createdY = container("y", {state:"created", health:"none",since:"0001-01-01T00:00:00Z"});
const orphan: Setup = {has:"a y",live:"a",started:"a",db:"y",more:{containers:[createdY]}};
it("1307 the independent judge must flag deploy of a back-only target",async()=>{
  const w=world(Y);
  const script=join(w.dir,"yaarian.sh");
  // Inject only at the deploy-specific check, without changing the fake.
  const original=readFileSync(script,"utf8");
  const changed=original.replace('[[ $2 == back ]] || ((', 'true || ((');
  assert.notEqual(changed,original);
  writeFileSync(script,changed);
  const result=await w.start("deploy a").done;
  assert.equal(result.code,0);
  assert.ok(w.get().log.includes("up"));
  console.log(result,w.now(),w.get().bad);
  assert.ok(w.get().bad.length>0,"judge did not reject deploy a on 048");
});
it("1305 back needs a witness at the instant of start",async()=>{
  const w=world(orphan);
  console.log((await w.run("status")).out);
  const result=await w.start("back a").done;
  console.log(result,w.now(),w.get().bad,w.get().log);
  console.log("status after:",(await w.start("status").done).out);
  assert.deepEqual(w.get().bad,[]);
});
it("1305 a cut after removal must leave enough evidence to retry back",async()=>{
  const baseline=world(orphan);
  await baseline.start("back a").done;
  const n=baseline.get().log.indexOf("rm")+1;
  assert.ok(n>0);
  const w=world(orphan);
  w.set({fault:{n,how:"cut"}});
  assert.equal((await w.run("back a")).code,null);
  w.set({fault:undefined});
  const next=await w.run("back a");
  console.log(next.out);
  assert.equal(next.code,0,next.out);
});
it("1306 status and the operator need the final list after a stop",async()=>{
  // After a cut newer image e has applied 048 and is finishing 049.
  const w=world({has:"a e",live:"e",started:"a e",db:"n",images:{e:{broken:false,fails:undefined,
    migrations:{...BASE,...NO,"049_fails.sql":"-- back: no: do the second step"}}},
    more:{containers:[container("e",{health:"starting"})]}});
  const refusal=await w.run("back a");
  assert.equal(refusal.code,1);
  assert.ok(!refusal.calls.includes("stop"));
  console.log("before stop",refusal.out);
  // A migration finishes before the operator's README 'server stop backend'.
  w.set({db:Object.keys(IMAGES.e!.migrations),containers:[container("e",{state:"exited",health:"none"})]});
  const after=await w.run("back a");
  console.log("after stop",after.out);
  assert.match(after.out,/049_fails.sql/);
  // The README uses only the original list. 049 also requires its own steps.
  assert.match(refusal.out,/049_fails.sql/);
});
