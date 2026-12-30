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
else if (step === "ps") { const service = a.at(-1); if (service !== "backend" || c) out(service); }
else if (step === "inspect") {
  if (a[1] !== "backend") out(s.unhealthy === a[1] ? "unhealthy" : "healthy");
  else out([c.image, c.state, c.health, c.restarts, "2026-12-30T10:00:00Z"].join(" "));
} else if (step === "psql") {
  if (last.startsWith("SELECT to_regclass")) out(s.db ? "t" : "f"); else out(s.db.join("\\n"));
} else if (step === "run") {
  for (const [file, line] of Object.entries(s.images[a.at(-3)].migrations)) out(file + " " + line);
} else if (step === "stop") { if (c && !s.stubborn) c.state = "exited", c.health = "unhealthy"; }
else if (step === "up") {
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

// Each row: the state before, the command, what it says, its exit code, then :live :ready :previous :pending.
type Row = [string, Setup, string, number, RegExp, string];
const B_AFTER_A: Setup = { live: "b", ready: "b", previous: "a" };
const deploy = (step: string, how: string, more: Setup = {}): Setup => ({ ...B_AFTER_A, ...more, fault: { step, how } });
const ROWS: Row[] = [
  ["a new version", B_AFTER_A, "deploy c", 0, /ready: c/, "c c b -"],
  ["the first one", {}, "deploy a", 0, /ready: a/, "a a - -"],
  ["a set started by hand", { live: "a" }, "deploy b", 0, /ready: b/, "b b a -"],
  ["a version put in by hand", { live: "c", ready: "b", previous: "a" }, "deploy d", 1, /Back in service: c/, "c c c -"],
  ["the same version again", B_AFTER_A, "deploy b", 0, /running and ready already/, "b b a -"],
  ["a fix for a stopped server", { ...B_AFTER_A, down: true }, "deploy d", 1, /Back in service: b/, "b b b -"],
  ["never ready, way back open", B_AFTER_A, "deploy d", 1, /not deployed. Back in service: b/, "b b b -"],
  ["never ready, way back shut", B_AFTER_A, "deploy e", 1, /048_new.sql: -- back: no.*\n.*left stopped. `server up -d`/s, "e b b -"],
  ["never ready, first one", {}, "deploy d", 1, /no version before/, "d - - -"],
  ["an image without a database migration", { live: "y", ready: "y", previous: "a", db: PLUS("") }, "deploy c", 1,
    /migration_missing_in_image: the database has 048_new.sql/, "y y a -"],
  ["an image that is not here", B_AFTER_A, "deploy gone", 1, /image_missing/, "b b a -"],
  ["settings that name another image", { ...B_AFTER_A, configured: "yaarian-backend:b" }, "deploy c", 1,
    /settings_image_not_live/, "b b a -"],
  ["Postgres not healthy", { ...B_AFTER_A, unhealthy: "postgres" }, "deploy c", 1, /postgres_not_healthy/, "b b a -"],
  ["Redis not healthy", { ...B_AFTER_A, unhealthy: "redis" }, "back", 1, /redis_not_healthy/, "b b a -"],
  ["a server that does not go", { ...B_AFTER_A, stubborn: true }, "deploy c", 1, /old_server_not_stopped/, "b b b -"],
  ["back", B_AFTER_A, "back", 0, /ready: a/, "a a b -"],
  ["back past `yes`", { live: "y", ready: "y", previous: "a", db: PLUS("") }, "back", 0, /ready: a/, "a a y -"],
  ["back past `no`", { live: "n", ready: "n", previous: "a", db: PLUS("") }, "back", 1,
    /back_refused: 048_new.sql: -- back: no: run the steps/, "n n a -"],
  ["back past no line", { live: "x", ready: "x", previous: "a", db: PLUS("") }, "back", 1, /no `-- back:` line/, "x x a -"],
  ["back past a file no image here has", { ...B_AFTER_A, db: PLUS("") }, "back", 1, /no image here has this file/, "b b a -"],
  ["back after a failed deploy", { live: "d", ready: "b", previous: "b", down: true }, "back", 0, /ready: b/, "b b b -"],
  ["back with nothing left", { live: "b", ready: "b", previous: "b" }, "back", 1, /nothing_to_go_back_to/, "b b b -"],
  ["back with no version before", { live: "a", ready: "a" }, "back", 1, /nothing_to_go_back_to/, "a a - -"],
  ["back to a version that is not ready", { live: "b", ready: "b", previous: "d" }, "back", 1,
    /left stopped. `back` tries it again and `deploy <tag>`/, "d b d -"],
  // Each step fails, then hangs.
  ...["fail", "hang"].flatMap((how): Row[] => [
    [`${how}: docker itself`, deploy("version", how), "deploy c", 1, /docker_does_not_answer/, "b b a -"],
    [`${how}: the image list`, deploy("image-ls", how), "deploy c", 1, /docker_does_not_answer/, "b b a -"],
    [`${how}: the commit`, deploy("image-inspect", how), "deploy c", 1, /docker_does_not_answer/, "b b a -"],
    [`${how}: the settings check`, deploy("config", how), "deploy c", 1, /settings_image_not_live/, "b b a -"],
    [`${how}: the database`, deploy("psql", how), "deploy c", 1, /database_not_asked/, "b b a -"],
    [`${how}: reading the image`, deploy("run", how), "deploy c", 1, /image_not_read/, "b b a -"],
    [`${how}: the container list`, deploy("ps", how), "deploy c", 1, /not_healthy/, "b b a -"],
    [`${how}: keeping the version before`, deploy("tag:previous", how), "deploy c", 1, /tag_not_set: previous/, "b b a -"],
    [`${how}: marking the start`, deploy("tag:pending", how), "deploy c", 1, /tag_not_set: pending/, "b b b -"],
    [`${how}: the stop`, deploy("stop", how), "deploy c", 1, /old_server_not_stopped/, "b b b -"],
    [`${how}: choosing it`, deploy("tag:live", how), "deploy c", 1, /tag_not_set: live/, "b b b c"],
    [`${how}: the start`, deploy("up", how), "deploy c", 1, /neither became ready/, "b b b -"],
    [`${how}: saying it is ready`, deploy("tag:ready", how), "deploy c", 1, /tag_not_set: ready/, "c b b c"],
    [`${how}: taking the mark away`, deploy("rmi:pending", how), "deploy c", 1, /tag_not_removed: pending/, "c c b c"],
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

  // Cut off after each step that changes something: status says so, and the same command again ends it.
  for (const [command, end] of [["deploy c", "c c b -"], ["back", "a a b -"]] as const) {
    for (const step of ["tag:previous", "tag:pending", "stop", "tag:live", "up", "tag:ready", "rmi:pending"]) {
      // `deploy` sets :previous before the stop, `back` after the new one is ready.
      it(`${command}, cut off after ${step}`, async () => {
        const at = world({ ...B_AFTER_A, fault: { step, how: "cut" } });
        await at.run(...command.split(" "));
        at.clearFault();
        const seen = await at.run("status");
        const marked = at.state().tags["yaarian-server:pending"] !== undefined;
        assert.equal(seen.out.includes("was cut off"), marked, seen.out);
        const again = await at.run(...command.split(" "));
        // A `back` cut after :ready moved is in service: it only clears the mark. One cut after the mark went was done,
        // so the same command again is a second `back`.
        const after: Record<string, string> = { "tag:ready": "a a a -", "rmi:pending": "b b a -" };
        const expected = (command === "back" && after[step]) || end;
        assert.equal(at.tagsNow(), expected, again.out);
        assert.equal(at.state().container.image, id(expected[0]!), again.out);
        assert.equal(at.state().container.state, "running");
      });
    }
  }

  it("a second `back` returns to the version just left, and only then", async () => {
    const at = world(B_AFTER_A);
    await at.run("back");
    assert.equal((await at.run("back")).code, 0);
    assert.equal(at.tagsNow(), "b b a -");
  });

  it("status says what runs and changes nothing", async () => {
    const at = world({ live: "e", ready: "b", previous: "b", down: true });
    const { code, out } = await at.run("status");
    assert.equal(code, 0, out);
    assert.match(out, /server: not running\npostgres: healthy\nredis: healthy\nchosen: e .*\n.*failed: `server up -d`.*\nback would start: b/);
    assert.equal(at.tagsNow(), "e b b -");
    assert.deepEqual(at.state().log.filter((step: string) => /^(tag|rmi|up|stop)/.test(step)), []);
    const good = world(B_AFTER_A);
    assert.match((await good.run("status")).out, /server: b \(commit b{12}\), since 2026.*restarts 0, healthy yes, ready yes/);
  });

  it("a second command at once ends at once", async () => {
    const at = world(deploy("stop", "hang"));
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
