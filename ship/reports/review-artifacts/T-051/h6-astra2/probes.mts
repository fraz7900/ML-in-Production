// infra/server/yaarian.sh against a pretended `docker`, first in PATH (T-051 H6). No container is started.
// Usage, from projects/yaarian: npx tsx scripts/server-command.test.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./copy.sh", import.meta.url));
const SCRATCH = fileURLToPath(new URL("./", import.meta.url));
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
// Append to the unmodified table helpers using review.py.
const show = (at:ReturnType<typeof world>, result:unknown) => console.log(at.tagsNow(), result);
it("1060 control",async()=>{
  const at=world({...B_AFTER_A,fault:{step:"up",how:"cut",skip:1}});
  at.change({images:{...at.state().images,[id("d")]:{...IMAGES.d,migrations:PLUS("-- back: yes")}}});
  await at.run("deploy","d");
  at.clearFault();
  show(at,await at.run("deploy","d"));
  assert.equal(at.tagsNow(),"b b a - -");
});
for (const setup of [{configured:"yaarian-backend:b"},{unhealthy:"redis"}]) {
  it("1150 status respects back preconditions "+JSON.stringify(setup),async()=>{
    const at=world({...B_AFTER_A,...setup});
    const seen=await at.run("status");
    const back=await at.run("back");
    show(at,{seen,back});
    assert.equal(back.code,1);
    assert.doesNotMatch(seen.out,/back would start: a/);
  });
}
for(const step of ["run","image-inspect","psql"]){
  it("1151 status unknown "+step,async()=>{
    const at=world({...B_AFTER_A,fault:{step,how:"fail"}});
    const seen=await at.run("status");
    show(at,seen);
    assert.equal(seen.code,1);
    assert.match(seen.out,/not known/);
  });
}
it("1152 adopt a ready C once during retry deploy C",async()=>{
  const at=world({...B_AFTER_A,live:"c",pending:"c",fault:{step:"readyz",how:"fail",skip:1}});
  const result=await at.run("deploy","c");
  show(at,result);
  assert.equal(at.state().log.includes("stop"),false);
});
it("1152 status must not contradict its own readiness",async()=>{
  const at=world({...B_AFTER_A,live:"c",fault:{step:"readyz",how:"fail",skip:1}});
  const result=await at.run("status");
  show(at,result);
  assert.doesNotMatch(result.out,/ready yes[\s\S]*chosen version failed/);
});
it("1153 interrupted back after a deploy that applied yes but was never ready",async()=>{
  const at=world({...B_AFTER_A,fault:{step:"up",how:"cut"}});
  at.change({images:{...at.state().images,[id("d")]:{...IMAGES.d,migrations:PLUS("-- back: yes")}}});
  show(at,await at.run("deploy","d"));
  assert.ok(at.state().db.includes("048_new.sql"));
  at.change({fault:{step:"tag:live",how:"cut"}});
  show(at,await at.run("back"));
  assert.equal(at.tagsNow(),"b b a - b");
  at.clearFault();
  show(at,await at.run("status"));
  const retry=await at.run("back");
  show(at,retry);
  assert.equal(retry.code,0);
  assert.equal(at.container().image,id("b"));
});
it("1154 refusal after settlement tells what changed",async()=>{
  const at=world({...B_AFTER_A,live:"n",pending:"n",db:PLUS("")});
  const before=at.tagsNow();
  const result=await at.run("back");
  show(at,{before,result});
  assert.match(result.out,/back_refused/);
  if(before!==at.tagsNow()) assert.doesNotMatch(result.out,/Nothing was changed/);
});
it("1155 both marks are kept evidence even when deploy wins",async()=>{
  const at=world({...B_AFTER_A,live:"y",ready:"a",down:true,pending:"y","pending-back":"n",db:PLUS("")});
  const result=await at.run("back");
  show(at,result);
  assert.match(result.out,/back_refused/);
});
it("1156 a failed lookup is not absence",async()=>{
  const at=world({...B_AFTER_A,live:"n",ready:"n",db:PLUS("")});
  // A host awk error only while looking up the installed file in N.
  writeFileSync(join(at.dir,"awk"),'#!/bin/bash\nrows=$(cat)\nif [[ $2 == n=048_new.sql && $rows == *"back: no"* ]]; then exit 2; fi\nexec /usr/bin/awk "$@" <<<"$rows"\n',{mode:0o755});
  const result=await at.run("deploy","y");
  show(at,result);
  assert.equal(result.code,1);
  assert.ok(!at.state().log.includes("stop"));
});
it("1157 a ready response arriving after the overall wait cannot win",async()=>{
  const at=world(B_AFTER_A);
  const script=join(at.dir,"yaarian.sh");
  writeFileSync(script,readFileSync(script,"utf8").replace("ready_seconds=60","ready_seconds=1"));
  const docker=join(at.dir,"docker");
  writeFileSync(docker,readFileSync(docker,"utf8").replace("const c = s.container;",'const c = s.container; if(step==="readyz" && c.image==="sha256:c") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1250);'));
  const result=await at.run("deploy","c");
  show(at,result);
  assert.equal(result.code,1);
});
it("1158 a cut during settlement followed by a health loss still preserves a way back",async()=>{
  const at=world({...B_AFTER_A,fault:{step:"tag:previous",how:"cut"}});
  show(at,await at.run("deploy","c"));
  assert.equal(at.tagsNow(),"c b b c -");
  at.change({fault:undefined,container:{...at.container(),state:"exited",health:"unhealthy"}});
  show(at,await at.run("back"));
  assert.equal(at.container().image,id("b"));
  const seen=await at.run("status");
  show(at,seen);
  assert.notEqual(at.state().tags["yaarian-server:previous"],id("b"));
});
it("1159 a change of health must not drop the pending back",async()=>{
  const at=world({...B_AFTER_A,fault:{step:"up",how:"cut"}});
  show(at,await at.run("deploy","c"));
  at.change({fault:{step:"tag:pending-deploy",how:"cut"},container:{...at.container(),health:"starting"}});
  show(at,await at.run("deploy","b"));
  assert.equal(at.tagsNow(),"c b a b -");
  at.change({fault:{step:"rmi:pending-deploy",how:"cut"}});
  show(at,await at.run("back"));
  assert.equal(at.tagsNow(),"c b a - a");
  at.change({fault:undefined,container:{...at.container(),health:"healthy"}});
  show(at,await at.run("status"));
  show(at,await at.run("back"));
  assert.equal(at.container().image,id("a"));
});
it("1162 a failed image scan gives no safe list for manual steps",async()=>{
  const at=world({...B_AFTER_A,fault:{step:"run",how:"fail"}});
  const result=await at.run("back");
  show(at,result);
  assert.match(result.out,/image_not_read/);
  assert.doesNotMatch(result.out,/how to do it by hand/);
});
