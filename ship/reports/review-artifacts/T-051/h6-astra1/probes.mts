// infra/server/yaarian.sh against a pretended `docker`, first in PATH (T-051 H6). No container is started.
// Usage, from projects/yaarian: npx tsx scripts/server-command.test.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { renameSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../projects/yaarian/infra/server/yaarian.sh", import.meta.url));
const SCRATCH = fileURLToPath(new URL("./table-cases/", import.meta.url));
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
if (step === "run" && s.commitLate) {
  s.db.push("048_new.sql"); s.commitLate = false;
}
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
} else if (step === "readyz") process.exitCode = !s.offline && c.health === "healthy" ? 0 : 1;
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
      env: { ...extra, PATH: `${dir}:${process.env.PATH}`, HOME: dir } });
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


let extra: Record<string,string> = {};
const ready = {live:"b",ready:"b",previous:"a"};
function change(at: ReturnType<typeof world>, mutate: (s:any)=>void) {
  const s=at.state(); mutate(s);
  writeFileSync(join(at.dir,"state.json"),JSON.stringify(s));
}
it("1050: a migration finishes during the next deploy",async()=>{
  const at=world({...ready,live:"n",pending:"n",previous:"b"});
  change(at,s=>{s.commitLate=true;s.container.health="starting"});
  const r=await at.run("deploy","c");
  console.log(r,at.tagsNow(),at.state().db);
  assert.notEqual(at.state().container.image,id("c"));
});
it("1051: two tries disagree on 048",async()=>{
  const at=world(ready);
  await at.run("deploy","e");
  assert.equal(at.tagsNow(),"e b b -");
  change(at,s=>{s.images[id("y")].broken=true});
  const r=await at.run("deploy","y");
  console.log(r,at.tagsNow());
  assert.notEqual(at.state().container.image,id("b"));
});
it("1052: a save by rename does not let the second through",async()=>{
  const at=world({...ready,fault:{step:"stop",how:"hang"}});
  const first=at.start(["deploy","c"]);
  for(let i=0;!at.state().log.includes("stop");i++) {assert.ok(i<500);await sleep(20)}
  writeFileSync(at.settings+".new",readFileSync(at.settings),{mode:0o600});
  renameSync(at.settings+".new",at.settings);
  const second=await at.run("deploy","a");
  console.log(second,at.tagsNow());
  await first.done;
  assert.match(second.out,/another_is_running/);
});
it("1053: current readyz fails with cached healthy",async()=>{
  const at=world(ready);
  change(at,s=>{s.offline=true});
  const r=await at.run("deploy","c");
  console.log(r,await at.run("status"));
  assert.notEqual(r.code,0);
});
it("1054: a cut after ready retains the return target",async()=>{
  const at=world({...ready,fault:{step:"tag:ready",how:"cut"}});
  await at.run("back");at.clearFault();
  console.log(await at.run("status"),await at.run("back"),at.tagsNow());
  assert.equal(at.tagsNow(),"a a b -");
});
it("1055: status distinguishes a refused rollback",async()=>{
  const at=world(ready);
  await at.run("deploy","e");
  const r=await at.run("status");
  console.log(r,await at.run("back"));
  assert.doesNotMatch(r.out,/back would start: b/);
});
it("1056: whitespace accepted by migration-back",async()=>{
  const at=world({...ready,live:"y",ready:"y",db:PLUS("")});
  const line="-- back: yes ";
  const source=readFileSync(join(process.cwd(),"services/backend/src/migration-back.test.ts"),"utf8");
  const regex = new RegExp(source.match(/const BACK_LINE = \/(.*)\/;/)![1]!);
  assert.ok(source.includes(".trimEnd()") && regex.test(line.trimEnd()));
  change(at,s=>{s.images[id("y")].migrations=PLUS(line)});
  const r=await at.run("back");console.log(r);
  assert.equal(r.code,0);
});
it("1057: caller's exported function cannot defeat exclusion",async()=>{
  const at=world(ready);
  extra={"BASH_FUNC_flock%%":"() { return 1; }"};
  try {
    const r=await at.run("deploy","c");console.log(r);
    assert.equal(r.code,0);
  }finally{extra={}}
});
it("1058: interruption before pending does not silently destroy history",async()=>{
  const at=world({...ready,fault:{step:"tag:previous",how:"cut"}});
  await at.run("deploy","c");at.clearFault();
  const r=await at.run("status");console.log(r,at.tagsNow());
  assert.ok(at.tagsNow()==="b b a -" || r.out.includes("cut off"));
});
it("1059: pending with a new healthy server still means the last running version is the new one",async()=>{
  const at=world({...ready,fault:{step:"tag:ready",how:"fail"}});
  await at.run("deploy","c");at.clearFault();
  assert.equal(at.state().container.image,id("c"));
  assert.equal(at.state().container.health,"healthy");
  const r=await at.run("deploy","d");console.log(r,at.tagsNow());
  assert.equal(at.state().container.image,id("c"));
});
it("1060: cut during automatic rollback can be finished by repeating deploy",async()=>{
  const at=world({...ready,fault:{step:"up",how:"cut",skip:1}});
  change(at,s=>{s.images[id("d")].migrations=PLUS("-- back: yes")});
  await at.run("deploy","d");at.clearFault();
  console.log(await at.run("status"),await at.run("deploy","d"),at.tagsNow());
  assert.ok(!at.state().tags["yaarian-server:pending"]);
});
it("1061: a cut after a completed tag swap cannot undo itself when health briefly goes bad",async()=>{
  const at=world({...ready,fault:{step:"tag:previous",how:"cut"}});
  await at.run("back");at.clearFault();
  assert.equal(at.tagsNow(),"a a b a");
  change(at,s=>{s.container.health="starting";});
  const r=await at.run("back");console.log(r,at.tagsNow());
  assert.equal(at.state().container.image,id("a"));
});
it("1062: retry back while the replacement is starting can still find the yes in ready",async()=>{
  const at=world({...ready,ready:"y",live:"y",db:PLUS(""),fault:{step:"up",how:"cut"}});
  await at.run("back");at.clearFault();
  assert.equal(at.tagsNow(),"a y a a");
  change(at,s=>{s.container.health="starting"});
  const r=await at.run("back");console.log(r,at.tagsNow());
  assert.equal(r.code,0);
});
it("1063: a failed Docker read is not proof of unhealthy dependencies",async()=>{
  const at=world({...ready,fault:{step:"inspect",how:"fail",skip:1}});
  const r=await at.run("status");console.log(r);
  assert.doesNotMatch(r.out,/postgres: not healthy/);
});
it("1064: back while the current server is applying a no",async()=>{
  const at=world({...ready,live:"n",pending:"n",previous:"b"});
  change(at,s=>{s.commitLate=true;s.container.health="starting"});
  const r=await at.run("back");
  console.log(r,at.tagsNow(),at.state().db);
  assert.notEqual(at.state().container.image,id("b"));
});

