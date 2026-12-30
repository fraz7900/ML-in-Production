// infra/server/yaarian.sh against a pretended `docker`, first in PATH (T-051 H6). No container is started.
// Usage, from projects/yaarian: npx tsx scripts/server-command.test.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const fault = s.fault && s.fault.step === step && !(s.fault.skip-- > 0) ? s.fault : undefined;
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
else if (step === "ps") { const service = a.at(-1); if (service !== "backend" || c) out(service); if (service === "backend" && s.two) out("backend-two"); }
else if (step === "inspect") { if (a[1].includes("\\n")) process.exit(1);
  if (a[1] !== "backend") out(s.unhealthy === a[1] ? "unhealthy" : "healthy");
  else out([c.image, c.state, c.health, c.restarts, "2026-12-30T10:00:00Z"].join(" "));
} else if (step === "psql") {
  if (last.startsWith("SELECT to_regclass")) out(s.db ? "t" : "f"); else out(s.db.join("\\n"));
} else if (step === "run") {
  for (const [file, line] of Object.entries(s.images[a.at(-3)].migrations)) out(file + " " + line);
} else if (step === "stop") { if (s.late) { s.db = [...new Set([...s.db, ...Object.keys(s.images[c.image].migrations)])]; s.late = false; } if (c && !s.stubborn) c.state = "exited", c.health = "unhealthy"; }
else if (step === "rm") { s.two = false; s.container = null; }
else if (step === "up") { s.two = false;
  const image = id(s.configured);
  const good = !s.images[image].broken;
  s.container = { image, state: good ? "running" : "restarting", health: good ? "healthy" : "starting", restarts: good ? 0 : 3 };
  s.db = [...new Set([...(s.db || []), ...Object.keys(s.images[image].migrations)])];
} else if (step === "readyz") process.exitCode = c.health === "healthy" ? 0 : 1;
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
const PROJECT_TAGS = ["live", "ready", "previous", "pending"] as const;
type Tags = Partial<Record<(typeof PROJECT_TAGS)[number], string>>;
type Setup = Tags & { runs?: string; down?: boolean; db?: Record<string, string>; fault?: object; unhealthy?: string;
  stubborn?: boolean; configured?: string };

const id = (letter: string) => `sha256:${letter}`;
mkdirSync(SCRATCH, { recursive: true });
const root = mkdtempSync(join(SCRATCH, "command-"));
after(() => rmSync(root, { recursive: true, force: true }));

function world(setup: Setup) {
  const dir = mkdtempSync(join(root, "case-"));
  const program = (name: string, text: string) => writeFileSync(join(dir, name), text, { mode: 0o755 });
  program("docker", FAKE_DOCKER);
  // Short limits and no pauses: a hang is over in two seconds.
  program("timeout", `#!/bin/sh\nshift 4\nexec /usr/bin/timeout --foreground -k 1 2 "$@"\n`);
  program("sleep", "#!/bin/sh\n");
  const settings = join(dir, "server.env");
  writeFileSync(settings, `SECRET=${MARK}\n`, { mode: 0o600 });
  const tags: Record<string, string> = {};
  for (const letter of Object.keys(IMAGES)) tags[`yaarian-backend:${letter}`] = id(letter);
  for (const name of PROJECT_TAGS) if (setup[name]) tags[`yaarian-server:${name}`] = id(setup[name]);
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
  const start = (args: string[]) => {
    const child = spawn("bash", [SCRIPT, settings, ...args], { detached: true,
      env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir } });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk));
    child.stderr.on("data", (chunk: Buffer) => (out += chunk));
    const done = new Promise<{ code: number | null; out: string }>((resolve) =>
      child.on("close", (code) => resolve({ code, out })));
    return { child, done };
  };
  const run = async (...args: string[]) => {
    const result = await start(args).done;
    assert.ok(!result.out.includes(MARK), "a settings value was printed");
    return result;
  };
  const tagsNow = () => PROJECT_TAGS.map((name) => state().tags[`yaarian-server:${name}`]?.slice(7) ?? "-").join(" ");
  return { dir, settings, state, clearFault, start, run, tagsNow };
}


// ---- Review T-051 H6, round 1, Opus. Every case says what the brief or README asks for: red at 5387add71 is a finding.
import { renameSync, copyFileSync } from "node:fs";
type World = ReturnType<typeof world>;
const change = (at: World, more: object) =>
  writeFileSync(join(at.dir, "state.json"), JSON.stringify({ ...at.state(), ...more }));
const Y: Setup = { live: "y", ready: "y", previous: "a", db: PLUS("") };

describe("review", { concurrency: 4 }, () => {
  // F-T-051-1030
  for (const [title, left] of [
    ["cut between create and start", { state: "created", health: "none", restarts: 0 }],
    ["cut in the wait", { state: "running", health: "starting", restarts: 0 }],
  ] as const) {
    it(`1030 back past yes, ${title}: the same command again goes on`, async () => {
      const at = world({ ...Y, fault: { step: "up", how: "cut" } });
      await at.run("back");
      change(at, { fault: undefined, container: { image: id("a"), ...left } });
      assert.match((await at.run("status")).out, /cut off on the way to a .*run it again/);
      const again = await at.run("back");
      assert.equal(again.code, 0, again.out);
    });
  }
  it("1030 back past yes did not become ready: `back` tries it again, as its last line says", async () => {
    const at = world(Y);
    change(at, { images: { ...at.state().images, [id("a")]: { ...IMAGES.a, broken: true } } });
    const first = await at.run("back");
    assert.match(first.out, /`back` tries it again/);
    change(at, { images: { ...at.state().images, [id("a")]: IMAGES.a } });
    const again = await at.run("back");
    assert.equal(again.code, 0, again.out);
  });
  it("1030 the way out named by `deploy` after that is not `back` again", async () => {
    const at = world({ ...Y, fault: { step: "up", how: "cut" } });
    await at.run("back");
    change(at, { fault: undefined, container: { image: id("a"), state: "created", health: "none", restarts: 0 } });
    const deployed = await at.run("deploy", "a");
    const back = await at.run("back");
    assert.ok(!(/Use `back`/.test(deployed.out) && back.code === 1), deployed.out + back.out);
  });

  // F-T-051-1031
  it("1031 back after a cut-off deploy whose migration (`no`) commits before the stop: the old one is not started", async () => {
    const at = world({ live: "n", runs: "n", ready: "b", previous: "b", pending: "n" });
    change(at, { late: true, container: { image: id("n"), state: "running", health: "starting", restarts: 0 } });
    const back = await at.run("back");
    const now = at.state();
    assert.ok(now.db.includes("048_new.sql"), "the case did not reach its point");
    assert.ok(!(now.container.image === id("b") && now.container.state === "running"), "old server on 048 (no): " + back.out);
  });
  it("1031 the same with `deploy` of an image without that migration", async () => {
    const at = world({ live: "n", runs: "n", ready: "b", previous: "b", pending: "n" });
    change(at, { late: true, container: { image: id("n"), state: "running", health: "starting", restarts: 0 } });
    const other = await at.run("deploy", "c");
    const now = at.state();
    assert.ok(now.db.includes("048_new.sql"), "the case did not reach its point");
    assert.ok(!(now.container.image === id("c") && now.container.state === "running"), "old server on 048 (no): " + other.out);
  });

  // F-T-051-1032
  it("1032 the settings file is saved by an editor (new file, same name) during a deploy: the second still ends at once", async () => {
    const at = world(deploy("stop", "hang"));
    const first = at.start(["deploy", "c"]);
    for (let waited = 0; !at.state().log.includes("stop"); waited += 20) {
      assert.ok(waited < 10_000, "the first never reached the stop");
      await sleep(20);
    }
    copyFileSync(at.settings, `${at.settings}.new`);
    chmodSync(`${at.settings}.new`, 0o600);
    renameSync(`${at.settings}.new`, at.settings);
    const seen = await at.run("status");
    const second = await at.run("back");
    await first.done;
    assert.match(seen.out, /is running now/, seen.out);
    assert.match(second.out, /another_is_running/, second.out);
  });

  // F-T-051-1033
  it("1033 status does not promise a `back` that is refused", async () => {
    const at = world({ live: "n", ready: "n", previous: "b", db: PLUS("") });
    const seen = await at.run("status");
    const back = await at.run("back");
    assert.ok(!(/back would start: b/.test(seen.out) && /back_refused/.test(back.out)), seen.out + back.out);
  });

  // F-T-051-1039
  it("1039 cut while Compose replaced the container, two are left: status answers and the same deploy again ends it", async () => {
    const at = world({ live: "c", runs: "b", down: true, ready: "b", previous: "b", pending: "c" });
    change(at, { two: true });
    const seen = await at.run("status");
    const again = await at.run("deploy", "c");
    assert.doesNotMatch(seen.out, /docker_does_not_answer/);
    assert.equal(again.code, 0, again.out);
  });

  // F-T-051-1034
  it("1034 two images hold different lines for one file: the `no` counts", async () => {
    const at = world({ live: "n", runs: "y", ready: "a", previous: "a", pending: "n", db: PLUS("") });
    change(at, { container: { image: id("y"), state: "running", health: "starting", restarts: 0 } });
    const back = await at.run("back");
    assert.equal(back.code, 1, back.out);
  });

  // F-T-051-1035: the line that the check in services/backend lets through.
  it("1035 a blank after `-- back: yes` passes the backend's check: the script takes it too", async () => {
    const at = world(Y);
    change(at, { images: { ...at.state().images, [id("y")]: { ...IMAGES.y, migrations: PLUS("-- back: yes ") } } });
    const back = await at.run("back");
    assert.equal(back.code, 0, back.out);
  });

  // F-T-051-1036
  it("1036 a mark left by a cut does not hide the version that was put in by hand and serves", async () => {
    const at = world({ live: "c", runs: "c", ready: "b", previous: "b", pending: "a" });
    const failed = await at.run("deploy", "d");
    assert.equal(at.state().container.image, id("c"), failed.out);
  });

  // F-T-051-1037: words.
  it("1037 a compose that cannot read the settings is not called a silent Docker or a wrong image", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "config", how: "fail" } });
    assert.doesNotMatch((await at.run("deploy", "c")).out, /settings_image_not_live/);
  });

  // F-T-051-1038
  it("1038 an exported function of the caller's shell does not take the place of a command", async () => {
    const at = world(B_AFTER_A);
    const child = spawn("bash", [SCRIPT, at.settings, "status"], { env: { PATH: `${at.dir}:${process.env.PATH}`, HOME: at.dir,
      "BASH_FUNC_flock%%": "() { echo CALLERS-FUNCTION; }" } });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk));
    await new Promise((resolve) => child.on("close", resolve));
    assert.doesNotMatch(out, /CALLERS-FUNCTION/);
  });
});
const B_AFTER_A: Setup = { live: "b", ready: "b", previous: "a" };
const deploy = (step: string, how: string): Setup => ({ ...B_AFTER_A, fault: { step, how } });
