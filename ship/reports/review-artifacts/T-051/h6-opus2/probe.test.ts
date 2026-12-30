// infra/server/yaarian.sh against a pretended `docker`, first in PATH (T-051 H6). No container is started.
// Usage, from projects/yaarian: npx tsx scripts/server-command.test.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = process.env.SCRIPT ?? fileURLToPath(new URL("../../projects/yaarian/infra/server/yaarian.sh", import.meta.url));
const SCRATCH = fileURLToPath(new URL("./tmp/", import.meta.url));
const MARK = "MARKED-SETTINGS-VALUE";

// One state file beside it. `fault` = { step, how: "fail" | "hang" | "cut", skip }: `cut` does the step, then kills
// the script and everything it runs.
const FAKE_DOCKER = `#!/usr/bin/env node
const fs = require("node:fs");
const sum = (text) => require("node:crypto").createHash("sha256").update(text).digest("hex");
const path = __dirname + "/state.json";
const s = JSON.parse(fs.readFileSync(path));
let a = process.argv.slice(2);
if (a[0] === "compose") a = ["compose", ...a.slice(7)];
const last = a.at(-1);
const step = a[0] === "tag" || a[0] === "rmi" ? a[0] + last.slice(last.indexOf(":"))
  : a[0] === "compose" ? (a[1] === "exec" ? (a.includes("psql") ? "psql" : "readyz") : a[1])
  : a[0] === "image" ? "image-" + a[1] : a[0];
s.log.push(step);
const save = () => { fs.writeFileSync(path + process.pid, JSON.stringify(s)); fs.renameSync(path + process.pid, path); };
const due = () => s.fault.n ? s.fault.n === s.log.length : s.fault.step === step && !(s.fault.skip-- > 0);
const fault = s.fault && due() ? s.fault : undefined;
if (process.env.CALLERS_OWN) s.leaked = true;
save();
if (fault?.how === "fail") { console.error("${MARK}"); process.exit(1); }
if (fault?.how === "hang") { setInterval(() => {}, 1000); return; }
const out = (text) => process.stdout.write(text + "\\n");
const id = (ref) => ref.startsWith("sha256:") ? ref : s.tags[ref];
const c = s.container;
if (step === "image-ls") { if (id(last)) out(id(last)); }
else if (step === "image-inspect") {
  const image = id(a[2]);
  const tags = Object.keys(s.tags).filter((tag) => s.tags[tag] === image);
  out(a[4].startsWith("{{join") ? tags.join(" ") + "|" + s.images[image].commit : s.images[image].commit);
} else if (step.startsWith("tag:")) s.tags[a[2]] = id(a[1]);
else if (step.startsWith("rmi:")) delete s.tags[a[1]];
else if (step === "config") out("postgres:16\\nredis:7\\n" + s.configured);
else if (step === "ps") {
  if (a.at(-1) !== "backend" || c) out(a.at(-1));
  if (a.at(-1) === "backend" && s.two) out("second");
} else if (step === "rm") { s.two = false; s.container = null; }
else if (step === "inspect") {
  if (a[1] === "second") out([c.image, "created", "none", 0, "-"].join(" ")); else
  if (a[1] !== "backend") out(s.unhealthy === a[1] ? "unhealthy" : "healthy");
  else out([c.image, c.state, c.health, c.restarts, "2026-12-30T10:00:00Z"].join(" "));
} else if (step === "psql") {
  if (last.includes("pg_advisory_xact_lock")) out("");
  if (s.held && last.includes("pg_advisory_xact_lock(786195022)")) s.db.push(s.held);
  if (last.includes("to_regclass")) out(s.db ? "t" : "f"); else out(s.db.join("\\n"));
} else if (step === "run") {
  for (const [file, line] of Object.entries(s.images[a.at(-3)].migrations)) out(file + " " + sum(line) + " " + line);
} else if (step === "stop") {
  // A statement that a cut-off start left behind commits now.
  if (s.late) s.db = [...new Set([...s.db, ...Object.keys(s.images[c.image].migrations)])], s.late = false;
  if (c && !s.stubborn) c.state = "exited", c.health = "unhealthy";
}
else if (step === "up") {
  s.two = false;
  const image = id(s.configured);
  const good = !s.images[image].broken;
  if (!s.stale) s.container = { image, state: good ? "running" : "restarting", health: good ? "healthy" : "starting", restarts: good ? 0 : 3,
    ...s.images[image].left };
  s.db = [...new Set([...(s.db || []), ...Object.keys(s.images[image].migrations)])];
} else if (step === "readyz") process.exitCode = !s.offline && (c.health === "healthy" || s.images[c.image].answers) ? 0 : 1;
save();
if (fault?.how === "cut") {
  const group = Number(fs.readFileSync("/proc/self/stat", "utf8").split(") ")[1].split(" ")[2]);
  process.kill(-group, "SIGKILL");
}
`;

const BASE = { "001_core.sql": "CREATE TABLE a();", "047_old.sql": "SELECT 1;" };
const PLUS = (line: string) => ({ ...BASE, "048_new.sql": line });
type Image = { commit: string; migrations: Record<string, string>; broken?: boolean };
const image = (letter: string, more: Partial<Image> = {}): Image => ({ commit: letter.repeat(40), migrations: BASE, ...more });
// a, b, c: good versions. y, n, x: one more migration (yes, no, no line). d: never ready. e: never ready, with `no`.
const IMAGES: Record<string, Image> = {
  a: image("a"), b: image("b"), c: image("c"),
  y: image("1", { migrations: PLUS("-- back: yes") }),
  n: image("2", { migrations: PLUS("-- back: no: run the steps") }),
  x: image("3", { migrations: PLUS("SELECT 1;") }),
  d: image("d", { broken: true }),
  e: image("e", { broken: true, migrations: PLUS("-- back: no: run the steps") }),
};
const PROJECT_TAGS = ["live", "ready", "previous", "pending-deploy", "pending-back"] as const;
type Tags = Partial<Record<(typeof PROJECT_TAGS)[number], string>>;
type Setup = Tags & { pending?: string; runs?: string; down?: boolean; db?: Record<string, string>; fault?: object; unhealthy?: string;
  stubborn?: boolean; configured?: string };

const id = (letter: string) => `sha256:${letter}`;
mkdirSync(SCRATCH, { recursive: true });
const root = mkdtempSync(join(SCRATCH, "command-"));
after(() => rmSync(root, { recursive: true, force: true }));

function world(setup: Setup) {
  const dir = mkdtempSync(join(root, "case-"));
  const program = (name: string, text: string) => writeFileSync(join(dir, name), text, { mode: 0o755 });
  program("docker", FAKE_DOCKER);
  const script = join(dir, "yaarian.sh");
  const source = readFileSync(SCRIPT, "utf8");
  assert.ok(source.includes("lock_dir=/run/lock\n"));
  writeFileSync(script, source.replace("lock_dir=/run/lock\n", `lock_dir=${dir}\n`));
  // Short limits and no pauses: a hang is over in two seconds.
  program("timeout", `#!/bin/sh\nshift 3\necho "$*" >> "\${0%/*}/calls"\nshift\nexec /usr/bin/timeout --foreground -k 1 "$(cat "\${0%/*}/limit")" "$@"\n`);
  writeFileSync(join(dir, "limit"), "2");
  program("sleep", "#!/bin/sh\n");
  const settings = join(dir, "server.env");
  writeFileSync(settings, `SECRET=${MARK}\n`, { mode: 0o600 });
  const tags: Record<string, string> = {};
  for (const letter of Object.keys(IMAGES)) tags[`yaarian-backend:${letter}`] = id(letter);
  for (const name of PROJECT_TAGS) if (setup[name]) tags[`yaarian-server:${name}`] = id(setup[name]);
  if (setup.pending) tags["yaarian-server:pending-deploy"] = id(setup.pending);
  const runs = setup.runs ?? setup.live;
  const broken = runs !== undefined && IMAGES[runs]!.broken === true;
  writeFileSync(join(dir, "state.json"), JSON.stringify({
    tags, images: Object.fromEntries(Object.entries(IMAGES).map(([letter, one]) => [id(letter), one])),
    container: runs === undefined ? null : { image: id(runs), state: setup.down ? "exited" : "running",
      health: setup.down || broken ? "unhealthy" : "healthy", restarts: 0 },
    db: Object.keys(setup.db ?? BASE), log: [], fault: setup.fault, unhealthy: setup.unhealthy,
    stubborn: setup.stubborn, configured: setup.configured ?? "yaarian-server:live",
  }));
  const state = () => JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));
  const clearFault = () => writeFileSync(join(dir, "state.json"), JSON.stringify({ ...state(), fault: undefined }));
  const change = (more: object) => writeFileSync(join(dir, "state.json"), JSON.stringify({ ...state(), ...more }));
  const container = () => state().container;
  const start = (args: string[], env: Record<string, string> = {}) => {
    const child = spawn("bash", [script, settings, ...args], { detached: true,
      env: { ...env, PATH: `${dir}:${process.env.PATH}`, HOME: dir } });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk));
    child.stderr.on("data", (chunk: Buffer) => (out += chunk));
    const done = new Promise<{ code: number | null; out: string }>((resolve) =>
      child.on("close", (code) => resolve({ code, out })));
    return { child, done };
  };
  const run = async (...args: string[]) => {
    const { child, done } = start(args);
    const limit = setTimeout(() => process.kill(-child.pid!, "SIGKILL"), 60_000);
    const result = await done;
    clearTimeout(limit);
    assert.ok(!result.out.includes(MARK), "a settings value was printed");
    return result;
  };
  const tagsNow = () => PROJECT_TAGS.map((name) => state().tags[`yaarian-server:${name}`]?.slice(7) ?? "-").join(" ");
  return { dir, settings, state, clearFault, change, container, start, run, tagsNow };
}


// ---- Review T-051 H6, round 2, Opus. Part 1: the programs of round 1, adapted to the new tags (`:pending` is `:pending-deploy`, or
// `:pending-back` where the cut command was `back`; five columns; `did not finish` for `cut off on the way to`).
type World = ReturnType<typeof world>;
const B_AFTER_A: Setup = { live: "b", ready: "b", previous: "a" };
const Y: Setup = { live: "y", ready: "y", previous: "a", db: PLUS("") };
const starting = { state: "running", health: "starting", restarts: 0 };
const serves = (at: World, letter: string) => at.container()?.image === id(letter) && at.container().state === "running";
const images = (at: World, letter: string, more: object) =>
  at.change({ images: { ...at.state().images, [id(letter)]: { ...IMAGES[letter]!, ...more } } });

describe("round 1", { concurrency: 4 }, () => {
  it("1030 status after a cut back says run it again, and it goes on", async () => {
    const at = world({ ...Y, fault: { step: "up", how: "cut" } });
    await at.run("back");
    at.change({ fault: undefined, container: { image: id("a"), ...starting } });
    assert.match((await at.run("status")).out, /back to a .*did not finish.*run it again/);
    assert.equal((await at.run("back")).code, 0);
  });
  it("1030 deploy and back do not send the person to each other", async () => {
    const at = world({ ...Y, fault: { step: "up", how: "cut" } });
    await at.run("back");
    at.change({ fault: undefined, container: { image: id("a"), state: "created", health: "none", restarts: 0 } });
    await at.run("deploy", "a");
    const back = await at.run("back");
    assert.equal(back.code, 0, back.out);
  });
  for (const command of ["back", "deploy c"]) it(`1031 1050 1064 ${command} while a no migration commits`, async () => {
    const at = world({ live: "n", ready: "b", previous: "b", pending: "n" });
    at.change({ late: true, container: { image: id("n"), ...starting } });
    await at.run(...command.split(" "));
    assert.ok(at.state().db.includes("048_new.sql"));
    assert.ok(!serves(at, "b") && !serves(at, "c"));
  });
  it("1033 1055 status and back agree after a failed no deploy", async () => {
    const at = world(B_AFTER_A);
    await at.run("deploy", "e");
    const seen = await at.run("status");
    assert.match(seen.out, /back is refused: 048_new.sql/);
    assert.match((await at.run("back")).out, /back_refused/);
  });
  it("1051 two tries disagree on 048", async () => {
    const at = world(B_AFTER_A);
    await at.run("deploy", "e");
    images(at, "y", { broken: true });
    await at.run("deploy", "y");
    assert.ok(!serves(at, "b"));
  });
  it("1053 offline readyz: deploy does not say ready", async () => {
    const at = world(B_AFTER_A);
    at.change({ offline: true });
    assert.equal((await at.run("deploy", "c")).code, 1);
  });
  it("1054 1061 a cut back is finished, both versions kept", async () => {
    for (const step of ["tag:previous", "tag:ready"]) {
      const at = world({ ...B_AFTER_A, fault: { step, how: "cut" } });
      await at.run("back");
      at.clearFault();
      at.change({ container: { ...at.container(), health: "starting" } });
      await at.run("back");
      assert.equal(at.tagsNow(), "a a b - -", step);
    }
  });
  it("1060 a cut during the automatic way back: the same deploy ends it", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "up", how: "cut", skip: 1 } });
    await at.run("deploy", "d");
    at.clearFault();
    await at.run("deploy", "d");
    assert.equal(at.tagsNow(), "b b a - -");
    assert.ok(serves(at, "b"));
  });
});

// Part 2: new in round 2. Each says what the brief, fix1.md or the README asks for: red is a finding.
describe("round 2", { concurrency: 4 }, () => {
  it("1130 a corrected build after a cut deploy whose migration commits late: one deploy or back still goes", async () => {
    // n (048 `no`) still starts after a Ctrl-C; the person corrects 048 and deploys y at once; n's 048 commits before the stop.
    const at = world({ live: "n", ready: "b", previous: "a", pending: "n" });
    at.change({ late: true, container: { image: id("n"), ...starting } });
    const first = await at.run("deploy", "y");
    assert.match(first.out, /left stopped/, first.out);
    const seen = await at.run("status");
    const ways: string[] = [];
    // n has every migration of the database, and it is the very file that was applied.
    for (const command of ["back", "deploy y", "deploy n"]) {
      const result = await at.run(...command.split(" "));
      ways.push(`$ ${command} -> ${result.code}\n${result.out}`);
      if (result.code === 0) return;
    }
    assert.fail(`${first.out}${seen.out}${ways.join("")}`);
  });
  it("1131 status when the settings file names another image: back is refused, status says so", async () => {
    const at = world({ ...B_AFTER_A, configured: "yaarian-backend:b" });
    const seen = await at.run("status");
    const back = await at.run("back");
    assert.match(back.out, /settings_image_not_live/);
    assert.ok(!/back would start: a/.test(seen.out), `${seen.code}\n${seen.out}$ back\n${back.out}`);
  });
  for (const service of ["redis", "postgres"]) it(`1132 status when ${service} is not healthy: back is refused, status says so`, async () => {
    const at = world({ ...B_AFTER_A, unhealthy: service });
    const seen = await at.run("status");
    const back = await at.run("back");
    assert.match(back.out, /_not_healthy/);
    assert.ok(!/back would start: a/.test(seen.out), `${seen.code}\n${seen.out}$ back\n${back.out}`);
  });
  it("1133 a refused deploy does not say that `back` starts what is running already", async () => {
    const at = world({ live: "y", ready: "y", previous: "a", "pending-deploy": "c", db: PLUS("") });
    const refused = await at.run("deploy", "b");
    const back = await at.run("back");
    assert.ok(!(/`back` starts y/.test(refused.out) && /running and ready already/.test(back.out)), refused.out + back.out);
  });
  it("1134 a version only chosen by hand has not failed", async () => {
    const at = world({ live: "c", runs: "b", ready: "b", previous: "a" });
    const seen = await at.run("status");
    assert.doesNotMatch(seen.out, /the chosen version failed/, seen.out);
  });
  it("1135 an image that could not be read is not a refusal in status", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "run", how: "fail" } });
    const seen = await at.run("status");
    assert.equal(seen.code, 1, seen.out);
  });
  it("1136 a readyz that Docker did not run is not `ready no`", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "readyz", how: "hang" } });
    const seen = await at.run("status");
    assert.doesNotMatch(seen.out, /ready no/, seen.out);
  });
  it("words: a refusal after the stop names all files and says left stopped", async () => {
    const at = world({ live: "n", ready: "b", previous: "a", pending: "n" });
    at.change({ late: true, container: { image: id("n"), ...starting } });
    const result = await at.run("deploy", "c");
    assert.match(result.out, /deploy_refused: migration_missing_in_image: .*048_new.sql.*left stopped/);
    assert.equal(at.tagsNow(), "n b a c -");
  });
  for (const [title, lock] of [["a folder", "mkdir"], ["a missing folder", "gone"]] as const) it(`lock: ${title} has its own word`, async () => {
    const at = world(B_AFTER_A);
    if (lock === "mkdir") mkdirSync(join(at.dir, "yaarian-server-command.lock"));
    else writeFileSync(join(at.dir, "yaarian.sh"), readFileSync(join(at.dir, "yaarian.sh"), "utf8").replace(`lock_dir=${at.dir}`, `lock_dir=${at.dir}/none`));
    for (const command of ["status", "back"]) {
      const result = await at.run(command);
      assert.match(result.out, /fault: lock_not_opened/);
      assert.equal(result.code, 1);
    }
  });
  it("clean start: relative script, relative settings with a blank, no HOME", async () => {
    const at = world(B_AFTER_A);
    writeFileSync(join(at.dir, "my env"), "A=1\n", { mode: 0o600 });
    const child = spawn("bash", ["yaarian.sh", "my env", "status"], { cwd: at.dir, env: { PATH: `${at.dir}:${process.env.PATH}` } });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk));
    child.stderr.on("data", (chunk: Buffer) => (out += chunk));
    const code = await new Promise((resolve) => child.on("close", resolve));
    assert.equal(code, 0, out);
    assert.match(out, /back would start: a/);
  });
});
// Part 3: added by this review.
describe("round 2, more", { concurrency: 4 }, () => {
  const old = { state: "running", health: "healthy", restarts: 3 };
  it("1137 a version put in by hand that has served since three restarts long ago: status does not call it failed", async () => {
    const at = world({ live: "c", ready: "b", previous: "a" });
    at.change({ container: { image: id("c"), ...old } });
    const seen = await at.run("status");
    assert.match(seen.out, /healthy yes, ready yes/);
    assert.doesNotMatch(seen.out, /the chosen version failed/, seen.out);
  });
  it("1137 the same: a deploy that fails goes back to it, not to the one before", async () => {
    const at = world({ live: "c", ready: "b", previous: "a" });
    at.change({ container: { image: id("c"), ...old } });
    const failed = await at.run("deploy", "d");
    assert.ok(serves(at, "c"), `${failed.out}${at.tagsNow()}`);
  });
  it("1137 control: with two restarts it goes back to it", async () => {
    const at = world({ live: "c", ready: "b", previous: "a" });
    at.change({ container: { image: id("c"), ...old, restarts: 2 } });
    await at.run("deploy", "d");
    assert.ok(serves(at, "c"));
  });
  it("1138 after the way by hand the next deploy takes that version over, and its last word is true", async () => {
    const at = world({ live: "n", ready: "b", previous: "a", pending: "y", db: PLUS("") });
    at.change({ images: { ...at.state().images, [id("c")]: { ...IMAGES.n, commit: "c".repeat(40) } } });
    const before = at.tagsNow();
    const first = await at.run("deploy", "c");
    const second = await at.run("deploy", "c");
    assert.ok(first.code === 0 || !/Nothing was changed/.test(first.out) || at.tagsNow() === before,
      `${before}\n${first.out}${second.code} ${second.out}${at.tagsNow()}`);
    assert.equal(first.code, 0, first.out);
  });
  it("1139 a kept image that was removed by hand: one command still goes, or a word names the image", async () => {
    const at = world({ live: "b", ready: "b", previous: "a" });
    const { [id("c")]: gone, ...rest } = at.state().images;
    void gone;
    at.change({ images: rest, container: { image: id("c"), state: "exited", health: "unhealthy", restarts: 0 } });
    const back = await at.run("back");
    const again = await at.run("deploy", "b");
    assert.ok(back.code === 0 || again.code === 0, back.out + again.out);
  });
});
void renameSync; void chmodSync; void existsSync; void sleep;
