// Random walks against the table's own pretended Docker, with my own judge beside its copy of the rule.
// Usage: node walk.mjs <walks> <seed> [hand]     hand: also the README's way by hand between the commands
// My judge knows what the script cannot: the bytes that were really applied (`applied`) and every image that ever ran
// (`ran`). At each `up`: every applied file is in the image with those bytes, or those bytes say `-- back: yes`.
// After each command: every image that ever ran still counts (mark, :live or container), and never two servers.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const TEST = readFileSync(at("../../projects/yaarian/scripts/server-command.test.ts"), "utf8");
const SCRIPT = readFileSync(process.env.SCRIPT ?? at("../../projects/yaarian/infra/server/yaarian.sh"), "utf8");
const swap = (text, from, to) => { if (!text.includes(from)) throw new Error(`not found: ${from}`); return text.replace(from, () => to); };
// The template literal of the test, evaluated with its one name.
const start = TEST.indexOf("const FAKE_DOCKER = `") + "const FAKE_DOCKER = ".length;
const literal = TEST.slice(start, TEST.indexOf("`;\n", start) + 1);
let fake = new Function("MARK", `return ${literal}`)("MARKED-SETTINGS-VALUE");
fake = swap(fake, "  judge(image);\n", `  judge(image);
  for (const [f, text] of Object.entries(s.applied)) {
    const own = files(image)[f];
    if (own === undefined ? text.split("\\n")[0] !== "-- back: yes" : own !== text) s.truth.push("untrue start of " + image + " on " + f);
  }
  if (!s.ran.includes(image)) s.ran.push(image);
`);
fake = swap(fake, "    if (!s.db.includes(file)) s.db.push(file);", "    if (!s.db.includes(file)) { s.db.push(file); s.applied[file] = files(image)[file]; }");

let seed = Number(process.argv[3] ?? 1);
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const pick = (list) => list[rnd(list.length)];
const id = (name) => `sha256:${name}`;
const root = (mkdirSync(at("tmp"), { recursive: true }), mkdtempSync(at("tmp/walk-")));

function firstState() {
  const texts = { "048_a.sql": ["-- back: yes", "-- back: yes", "-- back: no: x", "SELECT 1;", "-- back: yes\nother"],
    "049_b.sql": ["-- back: yes", "-- back: yes", "-- back: no: y"], "050_c.sql": ["-- back: yes", "-- back: no: z"] };
  const images = {}, tags = {};
  for (const [n, name] of ["a", "p", "q", "r", "s", "t"].entries()) {
    const migrations = { "001_core.sql": "CREATE TABLE a();" };
    const depth = n === 0 ? 0 : rnd(4);
    Object.entries(texts).forEach(([f, list], i) => { if (i < depth || (n && rnd(12) === 0)) migrations[f] = pick(list); });
    const broken = n !== 0 && rnd(4) === 0;
    images[id(name)] = { migrations, commit: String(n + 1).repeat(40).slice(0, 40), broken,
      ...(broken && rnd(2) ? { fails: pick(Object.keys(texts)) } : {}) };
    tags[`yaarian-backend:${name}`] = id(name);
  }
  return { tags, images, containers: [], db: [], applied: {}, ran: [], truth: [], log: [], bad: [], health: {}, configured: "yaarian-server:live" };
}

function command(dir, args) {
  return new Promise((resolve) => {
    const child = spawn("bash", [join(dir, "yaarian.sh"), join(dir, "server.env"), ...args], { detached: true,
      env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir } });
    let out = "";
    child.stdout.on("data", (c) => (out += c)); child.stderr.on("data", (c) => (out += c));
    child.on("close", (code) => resolve({ code, out }));
  });
}
function place(state) {
  const dir = mkdtempSync(join(root, "w-"));
  writeFileSync(join(dir, "docker"), fake, { mode: 0o755 });
  writeFileSync(join(dir, "yaarian.sh"), swap(swap(SCRIPT, "lock_dir=/run/lock\n", `lock_dir=${dir}\n`), "ready_seconds=60\n", "ready_seconds=4\n"));
  writeFileSync(join(dir, "server.env"), "SECRET=x\n", { mode: 0o600 });
  writeFileSync(join(dir, "state.json"), JSON.stringify(state));
  return dir;
}
const read = (dir) => JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));
const totals = {};
const count = (what) => (totals[what] = (totals[what] ?? 0) + 1);
let wrong = 0;

async function walk(number, plan) {
  const dir = place(plan.state);
  const story = [];
  const complain = (what) => { wrong++; console.log(`WALK ${number}: ${what}\n  ${story.join("\n  ")}\n  images ${JSON.stringify(read(dir).images)}`); };
  for (const step of plan.steps) {
    const s = read(dir);
    s.fault = undefined;
    if (step.hand) { // the README's way by hand: stop, tag, up
      const image = id(step.hand);
      const lacks = Object.entries(s.applied).filter(([f]) => !(f in s.images[image].migrations));
      s.tags["yaarian-server:live"] = image;
      const one = s.images[image];
      s.containers = [{ id: "hand" + s.log.length, image, since: "2026-12-30T11:00:00Z", state: one.broken ? "restarting" : "running",
        health: one.broken ? "starting" : "healthy", restarts: one.broken ? 3 : 0 }];
      if (!s.ran.includes(image)) s.ran.push(image);
      for (const f of Object.keys(one.migrations).sort()) { if (f === one.fails) break; if (!s.db.includes(f)) { s.db.push(f); s.applied[f] = one.migrations[f]; } }
      s.handLacks = lacks.length;
      writeFileSync(join(dir, "state.json"), JSON.stringify(s));
      story.push(`by hand ${step.hand}`);
      continue;
    }
    if (step.fault) s.fault = { n: s.log.length + 1 + step.fault.at, how: step.fault.how };
    writeFileSync(join(dir, "state.json"), JSON.stringify(s));
    // `status` first, on the state as it is (no fault), then the command.
    let line;
    if (!step.fault) {
      const seen = await command(place(s), ["status"]);
      line = new RegExp(`^${step.tag}: (deploy|back|refused: \\w+|not known)`, "m").exec(seen.out)?.[1] ?? "no line";
      if (seen.code !== (/not known/.test(seen.out) ? 1 : 0)) complain(`status ends with ${seen.code}: ${seen.out}`);
    }
    const did = await command(dir, [step.command, step.tag]);
    const now = read(dir);
    story.push(`${step.command} ${step.tag}${step.fault ? ` (${step.fault.how} at ${step.fault.at})` : ""} -> ${did.code} ${did.out.trim().replaceAll("\n", " / ")}   [status: ${line}]`);
    count(did.out.match(/fault: (\w+)/)?.[1] ?? (did.code === 0 ? "done" : /Back in service/.test(did.out) ? "back by itself" : did.code === null ? "cut" : "left stopped"));
    if (now.bad.length) return complain(`the table's judge: ${now.bad}`);
    if (now.truth.length) return complain(`my judge: ${now.truth}`);
    const counts = new Set([...Object.entries(now.tags).filter(([t]) => t.startsWith("yaarian-server:")).map(([, i]) => i), ...now.containers.map((c) => c.image)]);
    const lost = now.ran.filter((i) => !counts.has(i));
    if (lost.length) return complain(`an image that ran no longer counts: ${lost}`);
    if (line) {
      if (line.startsWith("refused") && !did.out.includes(`fault: ${line.slice(9)}`)) return complain("status refused, the command did not say the same");
      if ((line === "deploy" || (line === "back" && step.command === "back")) && /fault:/.test(did.out)) return complain("status promised, the command refused");
      if (line === "back" && step.command === "deploy" && !/migration_missing_in_image/.test(did.out)) return complain("status said back, deploy went on");
      if (line === "no line" && !/fault:/.test(did.out)) return complain("status had no line");
    }
  }
}

const plans = Array.from({ length: Number(process.argv[2]) }, (_, n) => ({ number: n, state: firstState(),
  steps: Array.from({ length: 7 }, () => process.argv[4] === "hand" && rnd(4) === 0 ? { hand: pick(["a", "p", "q", "r", "s", "t"]) }
    : { command: pick(["deploy", "deploy", "back"]), tag: pick(["a", "p", "q", "r", "s", "t"]),
      ...(rnd(3) === 0 ? { fault: { how: pick(["cut", "cut", "fail"]), at: rnd(45) } } : {}) }) }));
await Promise.all([1, 2, 3, 4].map(async () => { while (plans.length) { const p = plans.shift(); await walk(p.number, p); } }));
console.log("ends:", JSON.stringify(totals), "\nwrong:", wrong);
