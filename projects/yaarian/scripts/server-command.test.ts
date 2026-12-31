// infra/server/yaarian.sh against a pretended `docker`, first in PATH (T-051 H6). No container is started.
// Usage, from projects/yaarian: npx tsx scripts/server-command.test.ts
// The promises it holds: 1 never two servers, Postgres and Redis untouched; 2 no forbidden image is ever started;
// 3 "Nothing was changed" only when nothing was; 4 after cuts the same command ends the job; 5 `status` says what the
// command does; 6 limits, restarts, silence; 7 no settings value, one command at a time, the caller's shell.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url));
const SCRATCH = fileURLToPath(new URL("../../../data/h6/", import.meta.url));
const MARK = "MARKED-SETTINGS-VALUE";
const READY_SECONDS = 4;

// One state file beside it. `fault` = { n or step and skip, how: "fail" | "hang" | "slow" | "late" | "cut" }: `late` does
// the call and says that it failed, `cut` does it and kills the script and everything it runs. At every `up` it judges the
// rule itself, into `bad` (promises 1 and 2), from three lists of its own that only grow: what it ever started (`ever`),
// what `:live` ever named (`chosen`) and what ever got a `started-` mark (`marked`), also one set just before a cut.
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
  const counting = [...new Set([...s.ever, ...s.chosen, ...s.marked])];
  const changed = Object.entries(files(x)).some(([f, text]) => counting.some((c) => (files(c)[f] ?? text) !== text));
  const lacks = s.db.filter((m) => !(m in files(x)));
  const no = lacks.some((m) => !counting.some((c) => m in files(c)) ||
    counting.some((c) => m in files(c) && files(c)[m].split("\\n")[0].replace(/\\r$/, "") !== "-- back: yes"));
  // What cannot be read is not allowed, and neither is a start beside it.
  const blind = [x, ...counting].some((c) => s.images[c].unreadable);
  // Nor is an image whose commit does not have the form that the script accepts.
  const nameless = !/^[0-9a-f]{7,40}$/.test(s.images[x].commit);
  if (nameless || blind || changed || no || (lacks.length && Object.keys(files(x)).some((f) => !s.db.includes(f)))) s.bad.push("forbidden " + x);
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
  if (a[2].startsWith("yaarian-server:started-")) s.marked.push(s.tags[a[2]]);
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
  unreadable?: "fails" | "bad"; commit?: string };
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
  u: { unreadable: "fails" }, h: { unreadable: "bad" }, z: { commit: "" },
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
    [id(name), { commit: (n + 1).toString(16).padStart(2, "0").repeat(20), ...one, ...setup.images?.[name] }]));
  const state = { tags, images, containers: setup.runs ? [container(setup.runs)] : [], db: Object.keys(IMAGES[setup.db ?? "a"]!.migrations),
    log: [] as string[], bad: [] as string[], health: {}, configured: "yaarian-server:live", ...setup.more };
  // What the case says was started before it, and what `:live` named at its beginning.
  const ran = (state.containers as { image: string; since: string }[]).filter((c) => !c.since.startsWith("0001"));
  return { ...state, ever: [...words(setup.started).map(id), ...ran.map((c) => c.image)], chosen: setup.live ? [id(setup.live)] : [], marked: [] as string[] };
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
  ["an image without a commit", { ...B, has: "a b z" }, "deploy z", 1, /fault: image_without_commit: z .*Nothing was changed/,
    "b b a,b"],
  // An image built without its commit carries the Dockerfile's default.
  ["an image whose commit is unknown", { ...B, has: "a b z", images: { z: { commit: "unknown" } } }, "deploy z", 1,
    /fault: image_without_commit: z .*Nothing was changed/, "b b a,b"],
];

describe("yaarian.sh", { concurrency: 4 }, () => {
  for (const [title, setup, command, code, says, then] of ROWS) {
    it(title, async () => {
      const at = world(setup);
      const result = await at.run(command);
      assert.equal(result.code, code, result.out);
      assert.match(result.out, says);
      assert.equal(at.now(), then, result.out);
    });
  }
  // The states of the rows again, for `status`. Rows whose outcome only a start can show are left out.
  const STARTS = /never ready|committed|restarts|healthy but|stops$|does not stop|between the two/;
  for (const [title, setup] of ROWS.filter(([title]) => !STARTS.test(title) && !title.startsWith("running but"))) {
    it(`status keeps its word: ${title}`, async () => promised(setup, stateOf(setup)));
  }

  it("status says what runs, and names a started image that has no tag", async () => {
    const at = world({ ...Y, has: "y", live: "a" });
    const { code, out, calls } = await at.run("status");
    assert.equal(code, 0, out);
    assert.match(out, /server: y .*since 2026-12-30T09:00:00Z, restarts 0, healthy yes, ready yes/);
    assert.match(out, /chosen: .*\n.*`server up -d` would start the chosen one/);
    assert.match(out, /started image a .*no tag.*`docker tag a yaarian-backend:<name>`/);
    assert.ok(!calls.some((c) => ["tag", "rm", "stop", "up"].includes(c)));
  });
  it("status: a second container, and `not known` with exit 1", async () => {
    const two = world({ ...B, more: { containers: [container("b"), container("a", { state: "exited", id: "second" })] } });
    assert.match((await two.run("status")).out, /more than one server container/);
    for (const [step, says] of [["readyz", /ready not known/], ["ps", /not known/], ["psql", /b: not known/],
      ["inspect", /not known/], ["run", /b: not known: image_not_read/]] as const) { // one failed read, asked once
      const at = world({ ...B, more: { fault: { step, how: "fail" } } });
      const { code, out } = await at.run("status");
      assert.equal(code, 1, `${step}: ${out}`);
      assert.match(out, says);
      assert.doesNotMatch(out, /not healthy|refused: image/, out);
    }
  });
  it("a failed label or list of images is not known, never a refusal", async () => {
    for (const step of ["image-inspect", "image-ls"]) {
      const at = world({ ...B, more: { fault: { step, how: "fail" } } });
      const { code, out } = await at.run("status");
      assert.ok(code === 1 && !/refused/.test(out), `${step}: ${out}`);
    }
  });
  it("status promises nothing that it could not check: Postgres or /readyz not asked", async () => {
    const clean = (await world(B).run("status")).calls;
    for (const step of ["inspect", "readyz"]) { // that one call alone; the first `inspect` is that of Postgres
      const at = world({ ...B, more: { fault: { n: clean.indexOf(step) + 1, how: "fail" } } });
      const { code, out } = await at.run("status");
      assert.equal(code, 1, `${step}: ${out}`);
      assert.match(out, /^b: not known$/m, step);
      assert.doesNotMatch(out, /(deploy|back)$/m, step);
    }
  });
  // The position of the k-th call of this step in a clean run of the command.
  const position = async (setup: Setup, command: string, step: string, k = 1) => {
    const { calls } = await world(setup).run(command);
    let found = -1;
    for (let i = 0; i < k; i++) found = calls.indexOf(step, found + 1);
    assert.ok(found >= 0, `no ${step} number ${k} in ${calls.join(" ")}`);
    return found + 1;
  };
  const failing = (setup: Setup, n: number, how = "fail") => world({ ...setup, more: { ...setup.more, fault: { n, how } } });

  it("a service that could not be asked ends with 1, also beside a refusal", async () => { // 1300, 1277
    const setup = { ...B, more: { health: { postgres: "unhealthy" } } };
    const { code, out } = await failing(setup, await position(setup, "status", "inspect", 2)).run("status");
    assert.match(out, /redis: not known/);
    assert.equal(code, 1, out);
  });
  it("a name that could not be asked is never blank and never a refusal", async () => { // 1301
    for (const command of ["status", "back a"]) {
      const { calls } = await world(with48("n")).run(command);
      for (const n of calls.flatMap((step, i) => (step === "image-inspect" ? [i + 1] : []))) {
        const { code, out } = await failing(with48("n"), n).run(command);
        assert.equal(code, 1, `${command}, call ${n}: ${out}`);
        assert.doesNotMatch(out, /\(commit \)/, `${command}, call ${n}`);
        assert.match(out, /not known|image_not_read/, `${command}, call ${n}`);
      }
    }
  });
  it("`server up -d` is named only where it would start the chosen one", async () => { // 1302, 1275
    const other = await world({ ...B, live: "a", more: { configured: "yaarian-backend:b" } }).run("status");
    assert.doesNotMatch(other.out, /would start/);
    const paused = await world({ ...B, live: "a", more: { containers: [container("b", { state: "paused" })] } }).run("status");
    assert.match(paused.out, /^server: paused$/m);
    assert.doesNotMatch(paused.out, /would start/);
  });
  it("an empty health answer is not known", async () => { // 1303
    const { code, out } = await world({ ...B, more: { health: { redis: "" } } }).run("status");
    assert.match(out, /redis: not known/);
    assert.equal(code, 1, out);
  });
  it("a stop that was not seen says so, and after a failed stop nothing more happens", async () => { // 1278
    const after = (await world(B).run("deploy a")).calls;
    const look = after.indexOf("ps", after.indexOf("stop")) + 1;
    for (const [n, how] of [[look, "fail"], [after.indexOf("stop") + 1, "late"]] as const) {
      const at = failing(B, n, how);
      const { out, calls } = await at.run("deploy a");
      assert.match(out, /fault: old_server_not_seen_stopped: it may be stopped; see `status`/, how);
      assert.ok(!calls.includes("up"), out);
    }
    const still = await failing(B, after.indexOf("stop") + 1).run("deploy a");
    assert.match(still.out, /fault: old_server_not_stopped/);
    const bad: Setup = { has: "a d", live: "a", started: "a", runs: "a" };
    const clean = (await world(bad).run("deploy d")).calls;
    const second = clean.indexOf("stop", clean.indexOf("up"));
    const late = await failing(bad, clean.indexOf("ps", second) + 1).run("deploy d");
    assert.match(late.out, /fault: failed_server_not_seen_stopped: it may be stopped; see `status`/);
  });
  it("a /readyz that hangs is not ready", async () => { // 1279
    const at = world({ ...B, images: { b: { answers: "hangs" } } });
    const { code, out } = await at.run("deploy a");
    assert.equal(code, 0, out);
    assert.match(out, /ready: a/);
  });
  it("a deploy that lacks a migration says that only `back` starts it", async () => { // 1281
    assert.match((await world(Y).run("deploy a")).out, /only `back a` starts it/);
  });
  it("an image with two tags is called by the tag that was typed", async () => { // 1282
    const state = stateOf(B);
    state.tags["yaarian-backend:again"] = id("a");
    const { out } = await world(B, state).run("deploy again");
    assert.match(out, /ready: again /);
  });
  it("no sleep and no question once the time of the wait is used up", async () => { // 1308
    const clean = (await world(B).run("deploy a")).calls;
    const n = clean.indexOf("ps", clean.indexOf("up")) + 1;
    // `hang`: the question is ended by its limit. `slow`: it answers, after the wait is over, so nothing more is asked.
    for (const how of ["hang", "slow"]) {
      const at = world({ ...B, more: { fault: { n, how, ms: (READY_SECONDS + 1) * 1000 } } });
      if (how === "slow") {
        const limited = readFileSync(join(at.dir, "timeout"), "utf8");
        writeFileSync(join(at.dir, "timeout"), limited.replace('[ "$t" -lt "$l" ] && l=$t\n', ""));
      }
      await at.run("deploy a");
      const calls = readFileSync(join(at.dir, "calls"), "utf8").split("\n");
      const up = calls.findIndex((line) => line.includes(" up -d "));
      assert.match(calls[up + 1]!, / ps /);
      assert.match(calls[up + 2]!, / stop backend$/, `${how}\n${calls.slice(up).join("\n")}`);
    }
  });
  it("a second run names every file, also one applied after the first refusal", async () => { // 1306
    const at = world({ ...with48("e", "a e"), more: { db: Object.keys(IMAGES.y!.migrations), held: "049_fails.sql" } });
    assert.doesNotMatch((await at.run("back a")).out, /049_fails/);
    at.set({ containers: [container("e", { state: "exited" })] }); // `server stop backend`
    assert.match((await at.run("back a")).out, /048_new.sql of e .*049_fails.sql of e /);
  });
  it("a cut at `rm` loses no mark of a server started by hand", async () => { // 1280: marks before the removal
    const at = world({ has: "a y", live: "a", runs: "y", db: "y", more: { fault: { step: "rm", how: "cut" } } });
    await at.run("back a");
    at.set({ fault: undefined });
    const again = await at.run("back a");
    assert.equal(again.code, 0, again.out);
  });
  it("a cut after the removal of a never-started container changes no answer", async () => { // 1305
    const at = world({ has: "a y", live: "a", started: "a", db: "y", more: { fault: { step: "rm", how: "cut" },
      containers: [container("y", { state: "created", health: "none", since: "0001-01-01T00:00:00Z" })] } });
    await at.run("back a");
    assert.equal(at.get().containers.length, 1, "the run came as far as the removal");
    at.set({ fault: undefined });
    assert.match((await at.run("back a")).out, /fault: migration_unknown/);
  });
  it("the judge counts a mark that was set just before a cut", async () => { // 1385
    const at = world({ ...B, has: "a b y m", more: { fault: { step: "tag", skip: 2, how: "cut" } } });
    await at.run("deploy y");
    const { tags } = at.get();
    assert.ok(Object.entries(tags).some(([tag, image]) => tag.startsWith("yaarian-server:started-") && image === id("y")));
    assert.notEqual(tags["yaarian-server:live"], id("y"), "the cut came before `:live` moved");
    // A start of m, whose 048 differs, simulated on the pretended docker itself.
    at.set({ fault: undefined });
    const docker = join(at.dir, "docker");
    execFileSync(docker, ["tag", "yaarian-backend:m", "yaarian-server:live"]);
    execFileSync(docker, ["compose", "-", "-", "-", "-", "-", "-", "up", "--no-deps", "backend"]);
    assert.ok(at.get().bad.includes(`forbidden ${id("m")}`), at.get().bad.join(", "));
  });
  it("a mark that Docker refuses ends the run before anything starts", async () => { // 1375, row 1
    const at = world({ ...B, started: "", more: { fault: { step: "tag", skip: 0, how: "fail" } } });
    const { code, out } = await at.run("deploy a");
    assert.equal(code, 1, out);
    assert.match(out, /fault: tag_not_set: started-/);
    assert.ok(!at.get().log.includes("up"), at.now());
  });
  it("a failed new server that still runs after its stop is said, not `left stopped`", async () => { // 1375, row 2
    const { code, out } = await world({ has: "d", more: { stubborn: true } }).run("deploy d");
    assert.equal(code, 1, out);
    assert.match(out, /fault: failed_server_not_stopped/);
    assert.doesNotMatch(out, /left stopped/);
  });
  it("`status` ends with 1 where the running server's name could not be asked, beside a refusal", async () => { // 1375, row 3
    const setup: Setup = { ...B, live: "a", more: { health: { redis: "unhealthy" } } };
    const { code, out } = await failing(setup, await position(setup, "status", "image-inspect")).run("status");
    assert.match(out, /not known/);
    assert.equal(code, 1, out);
  });
  it("`status` waits for the statement that a cut-off start left behind", async () => { // 1375, row 4
    const { out } = await world({ has: "a y", live: "y", started: "a y",
      more: { held: "048_new.sql", containers: [container("y", { state: "exited" })] } }).run("status");
    assert.match(out, /^a: back$/m);
  });
  // The README's "An image that must not count", on the pretended docker: that image's containers go, and its mark and
  // `:live`. These rows alone also take it from the judge's lists: a person has removed it by hand.
  const removeByHand = (at: ReturnType<typeof world>, name: string) => {
    const { tags, ever, chosen, marked, containers } = at.get();
    const others = (list: string[]) => list.filter((image) => image !== id(name));
    at.set({ containers: containers.filter((one: { image: string }) => one.image !== id(name)), ever: others(ever),
      chosen: others(chosen), marked: others(marked), tags: Object.fromEntries(
        Object.entries(tags).filter(([tag, image]) => !(tag.startsWith("yaarian-server:") && image === id(name)))) });
  };
  it("the steps by hand keep the stopped container that alone records another image", async () => { // 1421
    const at = world({ has: "a y n u", started: "u", db: "n", more: { containers: [container("n", { state: "exited" })] } });
    assert.match((await at.run("deploy y")).out, /image_not_read: u /);
    removeByHand(at, "u");
    assert.match((await at.run("deploy y")).out, /migration_changed: 048_new.sql .* n \(/);
  });
  it("the judge forbids a start of, or beside, an image that cannot be read", () => { // 1423
    for (const [started, name] of [["a", "u"], ["a u", "a"]] as const) {
      const at = world({ has: "a u", started });
      const docker = join(at.dir, "docker");
      execFileSync(docker, ["tag", `yaarian-backend:${name}`, "yaarian-server:live"]);
      execFileSync(docker, ["compose", "-", "-", "-", "-", "-", "-", "up", "--no-deps", "backend"]);
      assert.ok(at.get().bad.includes(`forbidden ${id(name)}`), `${name}: ${at.get().bad.join(", ")}`);
    }
  });
  it("`status` refuses an image without a commit", async () => { // 1432
    const { out } = await world({ ...B, has: "a b z" }).run("status");
    assert.match(out, /^z: refused: image_without_commit: z /m);
  });
  it("the judge forbids a start of an image without a commit", () => { // 1439
    for (const commit of ["", "unknown"]) {
      const at = world({ has: "a z", images: { z: { commit } } });
      const docker = join(at.dir, "docker");
      execFileSync(docker, ["tag", "yaarian-backend:z", "yaarian-server:live"]);
      execFileSync(docker, ["compose", "-", "-", "-", "-", "-", "-", "up", "--no-deps", "backend"]);
      assert.ok(at.get().bad.includes(`forbidden ${id("z")}`), `"${commit}": ${at.get().bad.join(", ")}`);
    }
  });
  it("the typed tag is not said of another image whose name could not be asked", async () => { // 1431
    const at = world({ ...B, live: "a", more: { fault: { step: "image-inspect", skip: 1, how: "fail" } } });
    const { out } = await at.run("deploy a");
    assert.match(out, /fault: image_not_read: b\. Nothing was changed/);
    assert.doesNotMatch(out, /tag a\b/);
  });
  it("the typed tag is said also where the name of the target could not be asked", async () => { // 1424
    const state = stateOf(B);
    state.tags["yaarian-backend:again"] = id("a");
    const n = (await world(B, state).run("deploy again")).calls.indexOf("image-inspect") + 1;
    const at = world(B, state);
    at.set({ fault: { n, how: "fail" } });
    assert.match((await at.run("deploy again")).out, /fault: image_not_read: a, tag again\./);
  });
  for (const [title, setup, wrong, good, refusal] of [
    ["a damaged image that serves", { has: "a u", live: "u", started: "a u", runs: "u" }, "u", "a", /image_not_read: u /],
    ["a wrong file, the image `:live` and in the stopped container", { has: "a y m", live: "m", started: "y m", db: "y",
      more: { containers: [container("m", { state: "exited" })] } }, "m", "y", /migration_changed: 048_new.sql/],
  ] as const) {
    it(`${title}: refused, and after the steps by hand \`deploy\` starts`, async () => { // 1374, 1386
      const at = world(setup);
      assert.match((await at.run(`deploy ${good}`)).out, refusal);
      removeByHand(at, wrong);
      const { code, out } = await at.run(`deploy ${good}`);
      assert.equal(code, 0, out);
      assert.equal(at.get().tags["yaarian-server:live"], id(good));
    });
  }
  it("an image that cannot be read is called by the tag that was typed", async () => { // 1282
    const setup = { ...B, has: "a b u" };
    const state = stateOf(setup);
    state.tags["yaarian-backend:again"] = id("u");
    const { out } = await world(setup, state).run("deploy again");
    assert.match(out, /fault: image_not_read: again /);
  });
  it("the stop gets 90 s, `up` makes the server alone and pulls nothing, the caller's variables stay out", async () => {
    const at = world(B);
    await at.run("deploy a", { CALLERS_OWN: "1" });
    const calls = readFileSync(join(at.dir, "calls"), "utf8");
    // No call of the wait asks for more than the whole wait has (1280).
    const lines = calls.split("\n");
    const waited = lines.slice(lines.findIndex((line) => line.includes(" up -d ")) + 1,
      lines.findLastIndex((line) => line.includes(" exec -T backend ")) + 1);
    assert.ok(waited.length && waited.every((line) => Number(line.split(" ")[0]) <= READY_SECONDS), waited.join("\n"));
    assert.match(calls, /^90 docker compose .* stop backend$/m);
    assert.match(calls, /^60 docker compose .* up -d --no-deps --force-recreate --pull never backend$/m);
    assert.ok(!at.get().leaked);
  });
  it("an answer that comes after the time limit does not count", async () => {
    const clean = world(B);
    const first = (await clean.run("deploy a")).calls;
    const n = first.indexOf("readyz", first.indexOf("up")) + 1;
    const at = world(B);
    at.set({ fault: { n, how: "slow", ms: (READY_SECONDS + 1) * 1000 } });
    const result = await at.run("deploy a");
    assert.match(result.out, /did not become ready/);
    assert.equal(at.now().split(" ")[0], "b", result.out);
  });
  it("wrong use, and a settings file that others may read", async () => {
    const at = world(B);
    for (const args of ["", "deploy", "back", "deploy -x", "status now", "restart"]) {
      const { code, out } = await at.run(args);
      assert.equal(code, 2, args);
      assert.match(out, /usage: .*`status` lists/);
    }
    for (const mode of [0o604, 0o640]) {
      chmodSync(at.settings, mode);
      assert.match((await at.run("status")).out, /settings_file_readable_by_others/);
    }
    assert.equal(at.get().log.length, 0);
  });
  it("a question to /readyz that Docker does not run changes nothing", async () => {
    const at = world({ ...B, more: { fault: { step: "readyz", how: "fail" } } });
    const { out } = await at.run("deploy a");
    assert.match(out, /fault: docker_does_not_answer/);
    assert.equal(at.now(), "b b a,b");
  });
  it("a command waits a moment for the lock", async () => {
    const at = world(B);
    const holder = spawn("flock", [join(at.dir, "yaarian-server-command.lock"), "sleep", "0.7"]);
    await sleep(200);
    const { code, out } = await at.run("back b");
    assert.equal(code, 0, out);
    holder.kill();
  });
  it("a deploy runs while status is still asking", async () => {
    const at = world({ ...B, more: { fault: { step: "psql", how: "slow", ms: 3000 } } });
    const first = at.start("status");
    for (let waited = 0; !at.get().log.includes("psql"); waited += 50) {
      assert.ok(waited < 30_000, "status never asked the database");
      await sleep(50);
    }
    const second = await at.start("back b").done;
    assert.equal(second.code, 0, second.out);
    await first.done;
  });
  it("a second command ends at once, status says that one runs, a lost connection ends with one line", async () => {
    const at = world({ ...B, more: { fault: { step: "stop", how: "hang" } } });
    const first = at.start("deploy a");
    for (let waited = 0; !at.get().log.includes("stop"); waited += 50) {
      assert.ok(waited < 30_000, "the first never reached the stop");
      await sleep(50);
    }
    assert.match((await at.start("back a").done).out, /fault: another_is_running/);
    assert.match((await at.start("status").done).out, /refused now: another_is_running/);
    process.kill(-first.child.pid!, "SIGHUP");
    assert.match((await first.done).out, /cut off: ask status/);
  });
});

// Promise 6: Docker fails or stays silent at each call in turn; then the same command once more.
describe("Docker silent or failing at each call", () => {
  for (const how of ["fail", "hang"] as const) {
    it(`${how}: nothing forbidden starts, and the command again ends it`, async () => {
      const calls = (await world(B).run("deploy a")).calls.length;
      const numbers = Array.from({ length: calls }, (_, i) => i + 1);
      await pool(numbers, async (n) => {
        const at = world({ ...B, more: { fault: { n, how } } });
        if (how === "hang") writeFileSync(join(at.dir, "limit"), "3");
        const first = await at.run("deploy a");
        at.set({ fault: undefined });
        const again = await at.run("deploy a");
        assert.equal(again.code, 0, `${how} at ${n}: ${first.out}${again.out}`);
        assert.equal(at.now().split(" ")[0], "a");
      });
    });
  }
});

// Promise 4: a cut at every call, then a second cut somewhere else, then the same command, or another sound version.
describe("cut off at every call, twice", () => {
  for (const [command, setup, ends, instead] of [["deploy y", { has: "a b y", live: "a", started: "a", runs: "a" }, "y", "yw"],
    ["back a", { ...Y, has: "a b y yw" }, "a", "y"]] as [string, Setup, string, string][]) {
    it(`${command}`, async () => {
      const calls = (await world({ ...setup, has: "a b y yw" }).run(command)).calls.length;
      await pool(Array.from({ length: calls }, (_, i) => i + 1), async (n) => {
        const at = world({ ...setup, has: "a b y yw", more: { fault: { n, how: "cut" } } });
        assert.equal((await at.run(command)).code, null, `the first cut at ${n} did not happen`);
        // The second run too is cut: where it ends before the cut, again from the same state, half as far.
        const interrupted = at.get();
        for (let far = 1 + ((n * 7) % calls); ; far = Math.max(1, far >> 1)) {
          at.set({ ...interrupted, fault: { n: interrupted.log.length + far, how: "cut" } });
          if ((await at.run(command)).code === null) break;
          assert.ok(far > 1, `no second cut after ${n}`);
        }
        at.set({ fault: undefined });
        const other = world(setup, at.get());
        const again = await at.run(command);
        assert.equal(again.code, 0, `cuts at ${n}: ${again.out}`);
        assert.equal(at.now().split(" ")[0], ends, again.out);
        // Another sound version can be deployed instead: tried after every third cut.
        if (n % 3) return;
        const else_ = await other.run(`deploy ${instead}`);
        assert.equal(else_.code, 0, `cuts at ${n}, then ${instead}: ${else_.out}`);
        assert.equal(other.now().split(" ")[0], instead, else_.out);
      });
    });
  }
});
