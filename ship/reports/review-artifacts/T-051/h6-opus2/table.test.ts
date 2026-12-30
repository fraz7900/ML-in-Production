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

// Each row: the state before, the command, what it says, its exit code, then :live :ready :previous :pending.
type Row = [string, Setup, string, number, RegExp, string];
const B_AFTER_A: Setup = { live: "b", ready: "b", previous: "a" };
const deploy = (step: string, how: string, more: Setup = {}): Setup => ({ ...B_AFTER_A, ...more, fault: { step, how } });
const ROWS: Row[] = [
  ["a new version", B_AFTER_A, "deploy c", 0, /ready: c/, "c c b - -"],
  ["the first one", {}, "deploy a", 0, /ready: a/, "a a - - -"],
  ["a set started by hand", { live: "a" }, "deploy b", 0, /ready: b/, "b b a - -"],
  ["a version put in by hand", { live: "c", ready: "b", previous: "a" }, "deploy d", 1, /Back in service: c/, "c c b - -"],
  ["the same version again", B_AFTER_A, "deploy b", 0, /running and ready already/, "b b a - -"],
  ["a fix for a stopped server", { ...B_AFTER_A, down: true }, "deploy d", 1, /Back in service: b/, "b b a - -"],
  ["never ready, way back open", B_AFTER_A, "deploy d", 1, /not deployed. Back in service: b/, "b b a - -"],
  ["never ready, way back shut", B_AFTER_A, "deploy e", 1, /048_new.sql: -- back: no.*\n.*left stopped. `server up -d`/s, "e b a e -"],
  ["never ready, first one", {}, "deploy d", 1, /no version before/, "d - - d -"],
  ["an image without a database migration", { live: "y", ready: "y", previous: "a", db: PLUS("") }, "deploy c", 1,
    /migration_missing_in_image: the database has 048_new.sql/, "y y a - -"],
  ["an image that is not here", B_AFTER_A, "deploy gone", 1, /image_missing/, "b b a - -"],
  ["settings that name another image", { ...B_AFTER_A, configured: "yaarian-backend:b" }, "deploy c", 1,
    /settings_image_not_live/, "b b a - -"],
  ["Postgres not healthy", { ...B_AFTER_A, unhealthy: "postgres" }, "deploy c", 1, /postgres_not_healthy/, "b b a - -"],
  ["Redis not healthy", { ...B_AFTER_A, unhealthy: "redis" }, "back", 1, /redis_not_healthy/, "b b a - -"],
  ["a server that does not go", { ...B_AFTER_A, stubborn: true }, "deploy c", 1, /old_server_not_stopped/, "b b a c -"],
  ["back", B_AFTER_A, "back", 0, /ready: a/, "a a b - -"],
  ["back past `yes`", { live: "y", ready: "y", previous: "a", db: PLUS("") }, "back", 0, /ready: a/, "a a y - -"],
  ["back past `no`", { live: "n", ready: "n", previous: "a", db: PLUS("") }, "back", 1,
    /back_refused: 048_new.sql: -- back: no: run the steps/, "n n a - -"],
  ["back past no line", { live: "x", ready: "x", previous: "a", db: PLUS("") }, "back", 1, /no `-- back:` line/, "x x a - -"],
  ["back past a file no image here has", { ...B_AFTER_A, db: PLUS("") }, "back", 1, /no image here has this file/, "b b a - -"],
  ["back after a failed deploy", { live: "d", ready: "b", previous: "b", down: true }, "back", 0, /ready: b/, "b b b - -"],
  ["back with nothing left", { live: "b", ready: "b", previous: "b" }, "back", 1, /nothing_to_go_back_to/, "b b b - -"],
  ["back with no version before", { live: "a", ready: "a" }, "back", 1, /nothing_to_go_back_to/, "a a - - -"],
  ["a line that only :live has", { live: "y", runs: "b", down: true, ready: "b", previous: "a", db: PLUS("") }, "back", 0, /ready: b/,
    "b b a - -"],
  ["back to a version that is not ready", { live: "b", ready: "b", previous: "d" }, "back", 1,
    /left stopped. `back` tries it again and `deploy <tag>`/, "d b d - d"],
  // Each step fails, then hangs.
  ...["fail", "hang"].flatMap((how): Row[] => [
    [`${how}: docker itself`, deploy("version", how), "deploy c", 1, /docker_does_not_answer/, "b b a - -"],
    [`${how}: the image list`, deploy("image-ls", how), "deploy c", 1, /docker_does_not_answer/, "b b a - -"],
    [`${how}: the commit`, deploy("image-inspect", how), "deploy c", 1, /docker_does_not_answer/, "b b a - -"],
    [`${how}: the settings check`, deploy("config", how), "deploy c", 1, /settings_not_usable/, "b b a - -"],
    [`${how}: the database`, deploy("psql", how), "deploy c", 1, /database_not_asked/, "b b a - -"],
    [`${how}: reading the image`, deploy("run", how), "deploy c", 1, /image_not_read/, "b b a - -"],
    [`${how}: the container list`, deploy("ps", how), "deploy c", 1, /docker_does_not_answer/, "b b a - -"],
    [`${how}: keeping the version before`, deploy("tag:previous", how), "deploy c", 1, /tag_not_set: previous/, "c b a c -"],
    [`${how}: marking the start`, deploy("tag:pending-deploy", how), "deploy c", 1, /tag_not_set: pending-deploy/, "b b a - -"],
    [`${how}: the stop`, deploy("stop", how), "deploy c", 1, /old_server_not_stopped/, "b b a c -"],
    [`${how}: choosing it`, deploy("tag:live", how), "deploy c", 1, /tag_not_set: live/, "b b a c -"],
    [`${how}: the start`, deploy("up", how), "deploy c", 1, /neither became ready/, "b b a c -"],
    [`${how}: saying it is ready`, deploy("tag:ready", how), "deploy c", 1, /tag_not_set: ready/, "c b b c -"],
    [`${how}: taking the mark away`, deploy("rmi:pending-deploy", how), "deploy c", 1, /tag_not_removed: pending-deploy/, "c c b c -"],
  ]),
];

describe("yaarian.sh", { concurrency: 4 }, () => {
  for (const [title, setup, command, code, says, tags] of ROWS) {
    it(title, async () => {
      const at = world(setup);
      const result = await at.run(...command.split(" "));
      assert.match(result.out, says);
      assert.equal(result.code, code, result.out);
      assert.equal(at.tagsNow(), tags, result.out);
    });
  }

  // Cut off at every call of Docker in turn: status tells it, and the same command or `back` ends it in a good state.
  const Y_BACK: Setup = { live: "y", ready: "y", previous: "a", db: PLUS("") };
  for (const [command, then, setup, ends] of [["deploy c", "deploy c", B_AFTER_A, "c"], ["deploy c", "back", B_AFTER_A, "b"],
    ["deploy d", "back", B_AFTER_A, "b"], ["back", "back", B_AFTER_A, "a"], ["back", "back", Y_BACK, "a"]] as const) {
    it(`${command} on ${setup.live}, cut off at every call, then ${then}`, async () => {
      const clean = world(setup);
      await clean.run(...command.split(" "));
      const calls = clean.state().log.length;
      for (let n = 1; n <= calls; n++) {
        if (process.env.SHARD && n % 4 !== Number(process.env.SHARD)) continue;
        const at = world({ ...setup, fault: { n, how: "cut" } });
        await at.run(...command.split(" "));
        at.clearFault();
        const tags = () => at.state().tags;
        const marked = Object.keys(tags()).some((tag) => tag.startsWith("yaarian-server:pending"));
        const untouched = !marked && tags()["yaarian-server:ready"] === id(setup.ready!);
        const done = command === "back" && !marked && tags()["yaarian-server:ready"] === id(ends);
        const seen = await at.run("status");
        assert.equal(/did not finish/.test(seen.out), marked, `call ${n}: ${seen.out}`);
        const again = await at.run(...then.split(" "));
        const where = `cut at call ${n} of ${calls}: ${seen.out}${again.out}${at.tagsNow()}`;
        // A `back` before the deploy had marked anything, or after a `back` had taken its mark away, is a new `back`.
        const expected = then === "back" && command !== "back" && untouched ? "a"
          : then === "back" && done ? setup.live! : ends;
        assert.equal(at.container().image, id(expected), where);
        assert.equal(`${at.container().state} ${at.container().health}`, "running healthy", where);
        const [live, ready, previous, ...marks] = at.tagsNow().split(" ");
        assert.deepEqual([live, ready, ...marks], [expected, expected, "-", "-"], where);
        assert.ok(previous !== "-" && previous !== ready, where);
      }
    });
  }

  it("a second `back` returns to the version just left, and only then", async () => {
    const at = world(B_AFTER_A);
    await at.run("back");
    assert.equal((await at.run("back")).code, 0);
    assert.equal(at.tagsNow(), "b b a - -");
  });

  it("status says what runs and changes nothing", async () => {
    const at = world({ live: "e", ready: "b", previous: "b", down: true });
    const { code, out } = await at.run("status");
    assert.equal(code, 0, out);
    assert.match(out, /server: not running\npostgres: healthy\nredis: healthy\nchosen: e .*\n.*failed: `server up -d`.*\nback would start: b/);
    assert.equal(at.tagsNow(), "e b b - -");
    assert.deepEqual(at.state().log.filter((step: string) => /^(tag|rmi|up|stop)/.test(step)), []);
    const good = world(B_AFTER_A);
    assert.match((await good.run("status")).out, /server: b \(commit b{12}\), since 2026.*restarts 0, healthy yes, ready yes/);
  });

  it("a second command at once ends at once", async () => {
    const at = world(deploy("stop", "hang"));
    writeFileSync(join(at.dir, "limit"), "8");
    const first = at.start(["deploy", "c"]);
    for (let waited = 0; !at.state().log.includes("stop"); waited += 20) {
      assert.ok(waited < 10_000, "the first never reached the stop");
      await sleep(20);
    }
    const second = await at.run("back");
    assert.match(second.out, /another_is_running/);
    assert.equal(second.code, 1);
    assert.match((await at.run("status")).out, /is running now/);
    await first.done;
  });

  it("refuses wrong use and a settings file that others can read", async () => {
    const at = world(B_AFTER_A);
    for (const args of [[], ["deploy"], ["deploy", "a b"], ["deploy", "-x"], ["back", "now"], ["restart"]]) {
      assert.equal((await at.run(...args)).code, 2, args.join(" "));
    }
    chmodSync(at.settings, 0o640);
    assert.match((await at.run("status")).out, /settings_file_readable_by_others/);
    assert.ok(existsSync(at.settings) && at.state().log.length === 0);
  });
});

// What the two reviews of 5387add71 found. Each case says what must hold, whatever the tags are called.
describe("yaarian.sh, review round 1", { concurrency: 4 }, () => {
  const Y: Setup = { live: "y", ready: "y", previous: "a", db: PLUS("") };
  const starting = { state: "running", health: "starting", restarts: 0 };
  const is = (at: ReturnType<typeof world>, letter: string) => at.container().image === id(letter);

  for (const [title, left] of [["between create and start", { state: "created", health: "none", restarts: 0 }],
    ["in the wait", starting]] as const) {
    it(`1030 back past yes, cut ${title}: the same command again goes on`, async () => {
      const at = world({ ...Y, fault: { step: "up", how: "cut" } });
      await at.run("back");
      at.change({ fault: undefined, container: { image: id("a"), ...left } });
      const again = await at.run("back");
      assert.equal(again.code, 0, again.out);
    });
  }

  it("1030 back past yes that did not become ready: `back` tries it again", async () => {
    const at = world(Y);
    at.change({ images: { ...at.state().images, [id("a")]: { ...IMAGES.a, broken: true } } });
    assert.equal((await at.run("back")).code, 1);
    at.change({ images: { ...at.state().images, [id("a")]: IMAGES.a } });
    const again = await at.run("back");
    assert.equal(again.code, 0, again.out);
  });

  for (const command of ["back", "deploy c"]) {
    it(`1031 1050 1064 ${command}: a \`no\` migration that commits before the stop is seen`, async () => {
      const at = world({ live: "n", ready: "b", previous: "b", pending: "n" });
      at.change({ late: true, container: { image: id("n"), ...starting } });
      const result = await at.run(...command.split(" "));
      assert.ok(at.state().db.includes("048_new.sql"), "the case did not reach its point");
      assert.ok(at.container().state !== "running" || is(at, "n"), result.out);
      assert.equal(result.code, 1, result.out);
    });
  }

  it("1032 a settings file saved by rename does not let a second command in", async () => {
    const at = world(deploy("stop", "hang"));
    writeFileSync(join(at.dir, "limit"), "8");
    const first = at.start(["deploy", "c"]);
    for (let waited = 0; !at.state().log.includes("stop"); waited += 20) {
      assert.ok(waited < 10_000, "the first never reached the stop");
      await sleep(20);
    }
    writeFileSync(`${at.settings}.new`, readFileSync(at.settings), { mode: 0o600 });
    renameSync(`${at.settings}.new`, at.settings);
    const seen = await at.run("status");
    const second = await at.run("back");
    await first.done;
    assert.match(seen.out, /is running now/);
    assert.match(second.out, /another_is_running/);
  });

  it("1033 1055 status does not promise a `back` that is refused", async () => {
    const at = world({ live: "n", ready: "n", previous: "b", db: PLUS("") });
    const seen = await at.run("status");
    assert.doesNotMatch(seen.out, /back would start: b/);
    assert.match(seen.out, /refused.*048_new.sql/);
  });

  it("1034 two images hold different lines for one file: the `no` counts", async () => {
    const at = world({ live: "n", runs: "y", ready: "a", previous: "a", pending: "n", db: PLUS("") });
    at.change({ container: { image: id("y"), ...starting } });
    const back = await at.run("back");
    assert.equal(back.code, 1, back.out);
  });

  it("1036 a mark left by a cut does not hide the version that was put in by hand and serves", async () => {
    const at = world({ live: "c", ready: "b", previous: "b", pending: "a" });
    const failed = await at.run("deploy", "d");
    assert.ok(is(at, "c"), failed.out);
  });

  it("1037 a Compose that cannot read the settings is not called a wrong image", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "config", how: "fail" } });
    assert.match((await at.run("deploy", "c")).out, /settings_not_usable/);
  });

  it("1038 1057 an exported function of the caller does not take the place of a command", async () => {
    const at = world(B_AFTER_A);
    const { out } = await at.start(["deploy", "c"], { "BASH_FUNC_flock%%": "() { return 1; }" }).done;
    assert.match(out, /ready: c/);
  });

  it("1039 two containers left by a cut: status says it and the same deploy ends it", async () => {
    const at = world({ live: "c", runs: "b", down: true, ready: "b", previous: "b", pending: "c" });
    at.change({ two: true });
    assert.match((await at.run("status")).out, /a start was cut off/);
    const again = await at.run("deploy", "c");
    assert.equal(again.code, 0, again.out);
  });

  it("1051 two failed images with one file name: the way back stays shut", async () => {
    const at = world(B_AFTER_A);
    await at.run("deploy", "e");
    at.change({ images: { ...at.state().images, [id("y")]: { ...IMAGES.y, broken: true } } });
    const second = await at.run("deploy", "y");
    assert.equal(second.code, 1);
    assert.ok(!(is(at, "b") && at.container().state === "running"), second.out);
  });

  it("1053 Docker's last health is not enough: /readyz is asked now", async () => {
    const at = world(B_AFTER_A);
    at.change({ offline: true });
    const result = await at.run("deploy", "c");
    assert.equal(result.code, 1, result.out);
  });

  it("1054 a cut after :ready moved keeps the version to return to", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "tag:ready", how: "cut" } });
    await at.run("back");
    at.clearFault();
    await at.run("back");
    assert.equal(at.state().tags["yaarian-server:previous"], id("b"));
  });

  it("1058 a cut after :previous moved leaves a sign or leaves the tags", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "tag:previous", how: "cut" } });
    await at.run("deploy", "c");
    at.clearFault();
    const seen = await at.run("status");
    assert.ok(at.state().tags["yaarian-server:previous"] === id("a") || /cut off|did not finish/.test(seen.out), seen.out);
  });

  it("1059 a mark beside a ready new server: the next deploy that fails goes back to the new one", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "tag:ready", how: "fail" } });
    await at.run("deploy", "c");
    at.clearFault();
    const next = await at.run("deploy", "d");
    assert.ok(is(at, "c"), next.out);
  });

  it("1061 a `back` repeated after a cut never turns round", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "tag:previous", how: "cut" } });
    await at.run("back");
    at.clearFault();
    at.change({ container: { ...at.container(), health: "starting" } });
    const again = await at.run("back");
    assert.ok(is(at, "a"), again.out);
  });

  it("1062 `back` again while the server starts still finds the yes", async () => {
    const at = world({ ...Y, fault: { step: "up", how: "cut" } });
    await at.run("back");
    at.clearFault();
    at.change({ container: { ...at.container(), health: "starting" } });
    const again = await at.run("back");
    assert.equal(again.code, 0, again.out);
  });

  it("1063 an inspect that fails is not `not healthy`", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "inspect", how: "fail", skip: 1 } });
    const seen = await at.run("status");
    assert.doesNotMatch(seen.out, /not healthy/);
    assert.equal(seen.code, 1, seen.out);
  });
  it("status says the version of a cut `back` that is not in service now", async () => {
    const at = world({ live: "a", ready: "a", previous: "b", "pending-back": "a", down: true });
    assert.match((await at.run("status")).out, /back would start: a /);
  });
  it("a failed `image ls` while the other mark is taken away stops it before the server is touched", async () => {
    const clean = world(B_AFTER_A);
    await clean.run("deploy", "c");
    const steps: string[] = clean.state().log;
    // Calls are counted from 1.
    const n = steps.indexOf("image-ls", steps.indexOf("tag:pending-deploy")) + 1;
    const at = world({ ...B_AFTER_A, fault: { n, how: "fail" } });
    const result = await at.run("deploy", "c");
    assert.equal(result.code, 1, result.out);
    assert.match(result.out, /docker_does_not_answer/);
    assert.ok(!at.state().log.includes("stop"), result.out);
    assert.equal(at.tagsNow(), "b b a c -");
  });
  it("status does not send anyone to a `back` that it then calls refused", async () => {
    const at = world({ live: "b", ready: "b" });
    await at.run("deploy", "e");
    const seen = (await at.run("status")).out;
    assert.match(seen, /back is refused/);
    assert.doesNotMatch(seen, /again, or `back`/);
  });
  it("status does not only say `run it again` of a `back` that is refused after its mark was set", async () => {
    const at = world({ live: "n", ready: "a", "pending-back": "a", down: true, db: PLUS("") });
    const seen = (await at.run("status")).out;
    assert.match(seen, /back is refused/);
    assert.match(seen, /the last back to a .*: run it again; for `back` see the last line/);
  });
  it("a refused deploy names the version that `back` starts", async () => {
    const at = world({ live: "y", ready: "y", previous: "a", db: PLUS("") });
    assert.match((await at.run("deploy", "b")).out, /migration_missing_in_image: .*\. `back` starts a /);
  });
  it("a refused deploy says nothing of a `back` that is refused too", async () => {
    const at = world({ live: "n", ready: "n", previous: "a", db: PLUS("") });
    const result = await at.run("deploy", "b");
    assert.match(result.out, /migration_missing_in_image: /);
    assert.doesNotMatch(result.out, /`back` starts/);
  });
});

describe("yaarian.sh, what a fault in the script would show", { concurrency: 4 }, () => {
  const images = (at: ReturnType<typeof world>, letter: string, more: object) =>
    at.change({ images: { ...at.state().images, [id(letter)]: { ...IMAGES[letter]!, ...more } } });
  for (const [title, left] of [["running but not healthy", { state: "running", health: "starting", restarts: 0 }],
    ["healthy after three restarts", { state: "running", health: "healthy", restarts: 3 }]] as const) {
    it(`a start that is ${title} is not ready, and the server is left stopped`, async () => {
      const at = world({ live: "b", ready: "b" });
      images(at, "c", { left, answers: true });
      const result = await at.run("deploy", "c");
      assert.equal(result.code, 1, result.out);
      assert.match(result.out, /not deployed. Back in service: b/);
      assert.equal(at.container().image, id("b"), result.out);
      // It goes back at once, it does not wait out the 60 s.
      const log: string[] = at.state().log;
      assert.ok(left.restarts < 3 || log.indexOf("stop", log.indexOf("up")) - log.indexOf("up") < 10, log.join(" "));
    });
  }
  it("an old container that stays is not the new version", async () => {
    const at = world(B_AFTER_A);
    at.change({ stale: true, container: { image: id("b"), state: "running", health: "healthy", restarts: 0 } });
    assert.equal((await at.run("deploy", "c")).code, 1);
  });
  it("the stop gets 90 s, `up` recreates the server alone and pulls nothing, and the caller's variables stay out", async () => {
    const at = world(B_AFTER_A);
    await at.start(["deploy", "c"], { CALLERS_OWN: "1" }).done;
    const calls = readFileSync(join(at.dir, "calls"), "utf8").split("\n");
    assert.ok(calls.some((call) => /^90 docker compose .* stop backend$/.test(call)), calls.join("\n"));
    assert.ok(calls.some((call) => /^60 docker compose .* up -d --no-deps --force-recreate --pull never backend$/.test(call)));
    assert.ok(!at.state().leaked);
    const log: string[] = at.state().log;
    assert.ok(log.indexOf("stop") < log.indexOf("rm") && log.indexOf("rm") < log.indexOf("up"), log.join(" "));
    assert.ok(calls.includes("30 docker rm backend"), calls.join("\n"));
    assert.equal(at.tagsNow(), "c c b - -");
  });
  for (const [title, setup, args] of [["a first deploy that fails", {}, ["deploy", "d"]],
    ["a `back` that fails", { live: "b", ready: "b", previous: "d" }, ["back"]],
    ["a deploy with the way back shut", { live: "b", ready: "b" }, ["deploy", "e"]]] as const) {
    it(`${title} leaves the server stopped`, async () => {
      const at = world(setup);
      assert.equal((await at.run(...args)).code, 1);
      assert.equal(at.container().state, "exited");
    });
  }
  it("a settings file that only others may read is refused", async () => {
    const at = world(B_AFTER_A);
    chmodSync(at.settings, 0o604);
    assert.match((await at.run("status")).out, /settings_file_readable_by_others/);
  });
  it("a statement that commits while the lock is waited for is seen", async () => {
    const at = world(B_AFTER_A);
    at.change({ held: "048_new.sql" });
    const result = await at.run("deploy", "c");
    assert.match(result.out, /migration_missing_in_image: the database has 048_new.sql/);
  });
  it("a `back` cut before :ready moved is finished, not turned round", async () => {
    const at = world({ live: "a", ready: "b", previous: "c", "pending-back": "a" });
    assert.equal((await at.run("back")).code, 0);
    assert.equal(at.container().image, id("a"));
    assert.equal(at.tagsNow(), "a a b - -");
  });
  it("a lost connection ends it with one line", async () => {
    const at = world(deploy("stop", "hang"));
    writeFileSync(join(at.dir, "limit"), "8");
    const first = at.start(["deploy", "c"]);
    for (let waited = 0; !at.state().log.includes("stop"); waited += 20) {
      assert.ok(waited < 10_000, "the first never reached the stop");
      await sleep(20);
    }
    process.kill(-first.child.pid!, "SIGHUP");
    assert.match((await first.done).out, /cut off: ask status/);
  });
  it("a file that the database lacks may differ, one that it has may not", async () => {
    const at = world({ live: "n", ready: "n", previous: "a", db: PLUS("") });
    const changed = await at.run("deploy", "y");
    assert.match(changed.out, /migration_changed: 048_new.sql/);
    assert.equal(at.tagsNow(), "n n a - -");
    const fresh = world({ live: "n", ready: "b", previous: "a" });
    assert.equal((await fresh.run("deploy", "y")).code, 0);
  });
});
