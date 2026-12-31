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

const SCRIPT = process.env.SCRIPT!;
const SCRATCH = fileURLToPath(new URL("tmp/", import.meta.url));
const MARK = "MARKED-SETTINGS-VALUE";
const READY_SECONDS = 4;

// One state file beside it. `fault` = { n or step and skip, how: "fail" | "hang" | "slow" | "late" | "cut" }: `late` does
// the call and says that it failed, `cut` does it and kills the script and everything it runs. At every `up` it judges the
// rule itself, into `bad` (promises 1 and 2), from two lists of its own that only grow: what it ever started (`ever`) and
// what `:live` ever named (`chosen`). Nothing that the script wrote counts there.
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
  const counting = [...new Set([...s.ever, ...s.chosen])];
  const changed = Object.entries(files(x)).some(([f, text]) => counting.some((c) => (files(c)[f] ?? text) !== text));
  const lacks = s.db.filter((m) => !(m in files(x)));
  const no = lacks.some((m) => !counting.some((c) => m in files(c)) ||
    counting.some((c) => m in files(c) && files(c)[m].split("\\n")[0].replace(/\\r$/, "") !== "-- back: yes"));
  if (changed || no || (lacks.length && Object.keys(files(x)).some((f) => !s.db.includes(f)))) s.bad.push("forbidden " + x);
  // \`deploy\` starts no image that lacks a migration, except on the way back, after a start of the same run.
  if (s.command === "deploy" && lacks.length && !s.log.slice(s.from, -1).includes("up")) s.bad.push("deploy lacks " + x);
};
if (step === "image-ls") {
  if (a[2] === "-q") { if (s.tags[last]) out(s.tags[last]); }
  else for (const [tag, image] of Object.entries(s.tags)) if (tag.startsWith(last + ":")) out(tag.slice(last.length + 1) + " " + image);
} else if (step === "image-inspect") {
  const tags = Object.keys(s.tags).filter((tag) => s.tags[tag] === a[2]);
  out(a[4].startsWith("{{join") ? tags.join(" ") + "|" + s.images[a[2]].commit : s.images[a[2]].commit);
} else if (step === "tag") {
  s.tags[a[2]] = s.tags[a[1]] ?? a[1];
  if (a[2] === "yaarian-server:live") s.chosen.push(s.tags[a[2]]);
} else if (step === "rm") {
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
  out(last.includes("to_regclass") ? (s.fresh && !s.db.length ? "f" : "t") : s.db.join("\\n"));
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
  // \`starts\`: a person starts the container that was only made, at this very moment.
  for (const c of s.containers) if (s.starts && c.state === "created") c.state = "exited", c.since = "2026-12-30T11:00:00Z", s.ever.push(c.image);
} else if (step === "up") {
  const image = s.tags[s.configured];
  if (last !== "backend" || !a.includes("--no-deps")) s.bad.push("up " + a.join(" "));
  if (running()) s.bad.push("two servers");
  if (s.containers.length) s.bad.push("a container was left in place");
  if (!s.locked) s.bad.push("a start on a database not asked under the lock");
  judge(image);
  s.ever.push(image);
  const one = s.images[image];
  s.containers = [{ id: "k" + s.log.length, image, since: "2026-12-30T10:00:00Z", state: one.broken ? "restarting" : "running",
    health: one.broken ? "starting" : "healthy", restarts: one.broken ? 3 : 0, ...one.left }];
  for (const file of Object.keys(one.migrations).sort()) {
    if (file === one.fails) break;
    if (!s.db.includes(file)) s.db.push(file);
  }
} else if (step === "readyz") {
  const c = running();
  const answers = c && (s.images[c.image].answers ?? c.health === "healthy");
  // A /readyz that hangs: the question's own limit ends it with 3, without one the time limit of the call does.
  process.exitCode = answers === "hangs" ? (last.includes("AbortSignal.timeout(5000)") ? 3 : 124) : answers ? 0 : 3;
}
if (fault?.how === "late") process.exitCode = 1;
save();
if (fault?.how === "cut") {
  const group = Number(fs.readFileSync("/proc/self/stat", "utf8").split(") ")[1].split(" ")[2]);
  process.kill(-group, "SIGKILL");
}
`;

const BASE = { "001_core.sql": "CREATE TABLE a();", "047_old.sql": "SELECT 1;" };
const YES = { "048_new.sql": "-- back: yes" };
const NO = { "048_new.sql": "-- back: no: run the steps" };
type Image = { migrations: Record<string, string>; broken?: boolean; fails?: string; answers?: boolean | "hangs"; left?: object;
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
  const state = { tags, images, containers: setup.runs ? [container(setup.runs)] : [], db: Object.keys(IMAGES[setup.db ?? "a"]!.migrations),
    log: [] as string[], bad: [] as string[], health: {}, configured: "yaarian-server:live", ...setup.more };
  // What the case says was started before it, and what `:live` named at its beginning.
  const ran = (state.containers as { image: string; since: string }[]).filter((c) => !c.since.startsWith("0001"));
  return { ...state, ever: [...words(setup.started).map(id), ...ran.map((c) => c.image)], chosen: setup.live ? [id(setup.live)] : [] };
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
  file("sleep", '#!/bin/sh\necho "sleep $1" >> "${0%/*}/calls"\nexec /bin/sleep "$1"\n');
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
    set({ command: args.split(" ")[0], from: before });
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
  ["a container that was never started counts for nothing", { has: "a y", live: "a", started: "a", db: "y", more: { containers:
    [container("y", { state: "created", health: "none", since: "0001-01-01T00:00:00Z" })] } }, "back a", 1,
    /fault: migration_unknown: 048_new.sql/, "- a a"],
  ["two started images disagree, `yes` first", { has: "a y n", live: "a", started: "a y n", db: "y" }, "back a", 1,
    /fault: migration_no_back: 048_new.sql of n /, "- a a,n,y"],
  ["two started images disagree, `no` first", { has: "a y n", live: "a", started: "a n y", db: "y" }, "back a", 1,
    /fault: migration_no_back: 048_new.sql of n /, "- a a,n,y"],
  ["a new machine with an empty database", { has: "a", more: { db: [], fresh: true } }, "deploy a", 0, /ready: a/, "a a a"],
  ["a container started by hand between the two questions counts", { has: "a b y", live: "b", started: "a b", more: {
    held: "048_new.sql", starts: true, containers: [container("b"), container("y", { id: "second", state: "created",
    health: "none", since: "0001-01-01T00:00:00Z" })] } }, "deploy a", 1,
    /fault: migration_missing_in_image.*left stopped/, "- b a,b"],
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


const say = (name: string, holds: boolean, text: string) => console.log((holds ? "HOLDS  " : "BROKEN ") + name + "\n    " + text.trim().replaceAll("\n", "\n    "));
const nth = (calls: string[], step: string, n: number) => { let i = -1; while (n--) i = calls.indexOf(step, i + 1); return i + 1; };
// A run without the table's own assertions on `bad`: it is returned instead.
const raw = async (w: ReturnType<typeof world>, args: string) => {
  w.set({ command: args.split(" ")[0], from: w.get().log.length, bad: [] });
  const r = await w.start(args).done;
  return { ...r, bad: w.get().bad as string[] };
};
const NEVER = { state: "created", health: "none", since: "0001-01-01T00:00:00Z" };

const cases: (() => Promise<void>)[] = [
  async () => {
    const setup = { ...B, more: { health: { postgres: "unhealthy" } } };
    const n = nth((await world(setup).run("status")).calls, "inspect", 2);
    const { code, out } = await raw(world({ ...setup, more: { ...setup.more, fault: { n, how: "fail" } } }), "status");
    say("1300/1277 Postgres unhealthy, Redis not asked: exit 1", code === 1 && /redis: not known/.test(out), "exit " + code + "\n" + out);
  },
  async () => { // every image-inspect call of status and back fails in turn, also with a precondition refused
    const seen: string[] = [];
    for (const [setup, command] of [[with48("n"), "status"], [with48("n"), "back a"], [Y, "deploy a"],
      [{ ...with48("n"), more: { health: { redis: "unhealthy" } } }, "status"]] as [Setup, string][]) {
      const { calls } = await world(setup).run(command);
      for (const n of calls.flatMap((c, i) => (c === "image-inspect" ? [i + 1] : []))) {
        const { code, out } = await raw(world({ ...setup, more: { ...setup.more, fault: { n, how: "fail" } } }), command);
        if (code !== 1 || /\(commit \)/.test(out)) seen.push(command + " call " + n + ": exit " + code + "\n" + out);
      }
    }
    say("1301 no blank name, exit 1, at every failed look-up", seen.length === 0, seen.length + " wrong\n" + seen.slice(0, 2).join("\n"));
  },
  async () => {
    const { code, out } = await raw(world({ ...B, live: "a", more: { configured: "yaarian-backend:b" } }), "status");
    say("1302 settings name another image: no word about server up -d", !/would start/.test(out), "exit " + code + "\n" + out);
  },
  async () => {
    const { code, out } = await raw(world({ ...B, more: { health: { redis: "" } } }), "status");
    say("1303 empty health answer is not known", code === 1 && /redis: not known/.test(out), "exit " + code + "\n" + out);
  },
  async () => { // 1305, plain and with a cut at rm; status before
    const setup: Setup = { has: "a y", live: "a", started: "a", db: "y", more: { containers: [container("y", NEVER)] } };
    const before = await raw(world(setup), "status");
    const w = world(setup);
    const r = await raw(w, "back a");
    say("1305 only a never-started container says yes: refused, as status says", r.bad.length === 0 && r.code === 1 && /a: refused/.test(before.out),
      "bad " + JSON.stringify(r.bad) + ", exit " + r.code + "\n" + before.out + r.out);
  },
  async () => { // 1305, the never-started one beside the real one
    const setup: Setup = { has: "a b y", live: "b", started: "a b", db: "y", more: { containers: [container("b"), container("y", { ...NEVER, id: "second" })] } };
    const before = await raw(world(setup), "status");
    const r = await raw(world(setup), "back a");
    say("1305 beside a running server", r.bad.length === 0 && r.code === 1 && /a: refused: migration_unknown/.test(before.out), "exit " + r.code + "\n" + before.out + r.out);
  },
  async () => { // 1306: 049 commits between the refusal and the stop
    const w = world({ ...with48("e", "a e"), more: { db: Object.keys(IMAGES.y!.migrations), held: "049_fails.sql" } });
    const one = await raw(w, "back a");
    w.set({ containers: [container("e", { state: "exited" })] });
    const state = await raw(world({ has: "a e" }, w.get()), "status");
    const two = await raw(w, "back a");
    say("1306 after the stop both files are named, by status too", /048_new.*049_fails/.test(two.out) && /a: refused.*048_new.*049_fails/.test(state.out), one.out + state.out + two.out);
  },
  async () => { // 1308: time between the first question of the wait and the stop
    const n = nth((await world(B).run("deploy a")).calls, "up", 1) + 1;
    const w = world({ ...B, more: { fault: { n, how: "hang" } } });
    const began: number[] = [];
    const since = Date.now();
    const run = raw(w, "deploy a");
    let last = 0, ended = false;
    void run.then(() => (ended = true));
    while (!ended) {
      const log = (() => { try { return w.get().log as string[]; } catch { return []; } })();
      for (; last < log.length; last++) began[last] = Date.now() - since;
      await sleep(10);
    }
    const { out } = await run;
    const log = w.get().log as string[];
    const took = began[n]! - began[n - 1]!;
    say("1308 the wait ends with its time", log[n] === "stop" && took < READY_SECONDS * 1000 + 700, took + " ms for a wait of " + READY_SECONDS + " s, next call " + log[n] + "\n" + out);
  },
  async () => {
    const { out } = await raw(world({ ...B, live: "a", more: { containers: [container("b", { state: "paused" })] } }), "status");
    say("1275 paused", /server: paused/.test(out) && !/would start/.test(out), out);
  },
  async () => {
    const calls = (await world(B).run("deploy a")).calls;
    const { out } = await raw(world({ ...B, more: { fault: { n: nth(calls, "stop", 1) + 1, how: "fail" } } }), "deploy a");
    say("1278 the look after the stop fails", !/not_stopped/.test(out), out);
  },
  async () => {
    const r = await raw(world({ ...B, images: { b: { answers: "hangs" } } }), "deploy a");
    say("1279 /readyz hangs", r.code === 0, "exit " + r.code + "\n" + r.out);
  },
  async () => {
    const state = stateOf(B);
    state.tags["yaarian-backend:again"] = id("a");
    const r = await raw(world(B, state), "deploy again");
    const y = await raw(world(Y), "deploy a");
    say("1281/1282 typed tag, only back starts it", /ready: again/.test(r.out) && /only `back a` starts it/.test(y.out), r.out + y.out);
  },
  // My own questions.
  async () => { // is a refusal that hides the list named in the README?
    const setup = with48("n");
    const state = stateOf(setup);
    state.images[id("a")]!.commit = "unknown";
    state.containers = [container("n", { state: "exited" })];
    const r = await raw(world(setup, state), "back a");
    say("Q1 stopped, back to an image without a commit: every file is named", /048_new/.test(r.out), "exit " + r.code + "\n" + r.out);
  },
  async () => { // no_back hides mixed
    const setup: Setup = { has: "a n w", live: "n", started: "a n", db: "n", more: { containers: [container("n", { state: "exited" })] } };
    const r = await raw(world(setup), "back w");
    say("Q2 stopped, 048 is no and w has 049 of its own: both reasons are named", /048_new/.test(r.out) && /049_other/.test(r.out), "exit " + r.code + "\n" + r.out);
  },
  async () => { // migration_changed, the other image is :live and in the stopped container: remove its mark, again
    const setup: Setup = { has: "a y m", live: "y", started: "a y", db: "y", more: { containers: [container("y", { state: "exited" })] } };
    const w = world(setup);
    const one = await raw(w, "deploy m");
    const { ["yaarian-server:started-y"]: _gone, ...tags } = w.get().tags;
    w.set({ tags });
    const two = await raw(w, "deploy m");
    say("Q3 migration_changed ends once the other image's mark is removed", !/migration_changed/.test(two.out), one.out + two.out);
  },
  async () => { // a damaged image that :live and a container hold: the README sends to the way by hand
    const setup: Setup = { has: "a u", live: "u", started: "a u", db: "a", more: { containers: [container("u", { state: "exited" })] } };
    const w = world(setup);
    const { ["yaarian-server:started-u"]: _gone, ...tags } = w.get().tags;
    w.set({ tags });
    const r = await raw(w, "deploy a");
    say("Q4 damaged image held by :live: step 2 says something other than image_not_read", !/image_not_read/.test(r.out), "exit " + r.code + "\n" + r.out);
  },
  async () => { // the stop fails late, the look says stopped
    const calls = (await world(B).run("deploy a")).calls;
    const w = world({ ...B, more: { fault: { n: nth(calls, "stop", 1), how: "late" } } });
    const r = await raw(w, "deploy a");
    w.set({ fault: undefined });
    const again = await raw(w, "deploy a");
    say("Q5 stop ended with an error, the look sees it stopped", again.code === 0, r.out + again.out);
  },
  async () => { // failed deploy, and the failed one does not stop
    const setup: Setup = { has: "a d", live: "a", started: "a", runs: "a" };
    const calls = (await world(setup).run("deploy d")).calls;
    const w = world({ ...setup, more: { fault: { n: nth(calls, "stop", 2), how: "fail" } } });
    const r = await raw(w, "deploy d");
    say("Q6 the failed one does not stop: nothing more starts, and it is said", r.bad.length === 0 && /failed_server_not_stopped/.test(r.out) && r.code === 1, w.now() + "\n" + r.out);
  },
  async () => { // failed deploy, the way back fails too, its stop is not seen
    const setup: Setup = { ...B, has: "b d", more: {} };
    const w = world({ ...setup, images: { b: { broken: true } } });
    const r = await raw(w, "deploy d");
    say("Q7 both fail: left stopped, said so", r.code === 1 && /did not become ready either/.test(r.out) && w.now().startsWith("- "), w.now() + "\n" + r.out);
  },
  async () => { // the chosen one restarts all the time
    const r = await raw(world({ ...B, more: { containers: [container("b", { state: "restarting", restarts: 9 })] } }), "status");
    say("Q8 restarting chosen one: no word about server up -d", !/would start/.test(r.out), r.out);
  },
  async () => { // the way by hand as a whole, to a past n; then the person stops after 4, and after the tag of 5
    const setup = with48("n");
    const w = world(setup);
    w.set({ containers: [container("n", { state: "exited" })] });
    const after1 = await raw(w, "status");
    const two = await raw(w, "back a");
    const after4 = await raw(w, "status"); // a has its mark already
    w.set({ tags: { ...w.get().tags, "yaarian-server:live": id("a") } });
    const after5a = await raw(w, "status");
    const forward = await raw(world(setup, w.get()), "deploy n");
    w.set({ containers: [container("a")] });
    const after5b = await raw(w, "status");
    const n = await raw(w, "deploy n");
    say("Q9 the way by hand, stopped after each step", forward.code === 0 && n.code === 0 && n.bad.length === 0,
      ["after 1:", after1.out, "2:", two.out, "after 4:", after4.out, "after the tag of 5:", after5a.out, "deploy n from there:", forward.out, "after 5:", after5b.out, "deploy n:", n.out].join("\n"));
  },
  async () => { // Q3 the other way round: m was started by hand, y has the applied file and is wanted back
    const w = world({ has: "a y m", live: "m", started: "a y m", db: "y", more: { containers: [container("m", { state: "exited" })] } });
    const one = await raw(w, "back y");
    const { ["yaarian-server:started-m"]: _gone, ...tags } = w.get().tags;
    w.set({ tags });
    const two = await raw(w, "back y");
    say("Q3b the wrong image is :live and in the stopped container, its mark is removed", !/migration_changed/.test(two.out), one.out + two.out);
  },
];
for (const one of process.env.LAST ? cases.slice(-1) : cases) await one().catch((error: Error) => console.log("ERROR " + error.message.slice(0, 800)));
