// node data/s4-4i-opus-r2/foreign.mjs   "What it is not sure of it does not touch", at every place.
// After each kind of break, another program takes every free port (same target) and somebody opens every closed app.
// Then --stop runs with a writable note. `hits` = something of somebody else was removed or closed.
import fs from "node:fs";
import { rig, run, START, STOP, ok, rename, show } from "./lib.mjs";
const PORTS = [3000, 8081, 17880, 17881], SERIALS = ["FAKE_ONE", "FAKE_TWO"];
const target = (r, port) => {
  const noted = r.note().phones?.flatMap((p) => p.reversePorts).find((p) => p.phonePort === port);
  return `tcp:${noted?.hostPort ?? port}`;
};
function strangers(r) {
  for (const s of SERIALS) {
    for (const p of PORTS) {
      const key = `${s} tcp:${p}`;
      if (!r.world.ports.has(key)) { r.world.ports.set(key, target(r, p)); r.world.foreign.add(key); }
    }
    if (!r.world.open.has(s)) { r.world.open.add(s); r.world.foreignApp.add(s); }
  }
}
/** A second command over the same note and world, as after the first is dead. */
function later(r) {
  const n = rig({ world: r.world });
  if (fs.existsSync(r.path)) fs.copyFileSync(r.path, n.path);
  n.deps.readProcessStartTime = () => null;
  return n;
}
const crashedNow = Symbol("dead");
/** kill -9 at operation i: `done` says whether the command had reached the phone. */
async function killed(i, done, mode, prepare) {
  const r = prepare ? await prepare() : rig({ installed: false });
  let dead;
  const at = new Promise((d) => (dead = d));
  let k = 0;
  r.at = (what) => {
    if (++k !== i) return undefined;
    if (done && what.startsWith("-s ")) r.effect(split(what));
    if (!fs.existsSync(r.path)) { dead(null); return new Promise(() => {}); }
    fs.copyFileSync(r.path, `${r.path}.dead`);
    dead(what);
    return new Promise(() => {});
  };
  const ended = run(mode, r.deps).then(() => crashedNow, () => crashedNow);
  const where = await Promise.race([at, ended]);
  if (where === crashedNow) return null;
  if (where === null) return "no note yet";
  fs.copyFileSync(`${r.path}.dead`, r.path);
  return { r, where };
}
const split = (what) => what.split(" ");

async function sweepKill(title, mode, prepare) {
  const out = { places: 0, "somebody else's touched": [], "by hand": 0, "--stop closes the note": 0, "hangs or throws": [] };
  for (const done of [false, true]) {
    for (let i = 1; i < 80; i++) {
      const dead = await killed(i, done, mode, prepare).catch((e) => (e.code === "ENOENT" ? "no note yet" : Promise.reject(e)));
      if (dead === "no note yet") continue;
      if (!dead) break;
      out.places++;
      strangers(dead.r);
      const n = later(dead.r);
      const code = await run(STOP, n.deps).catch((e) => `threw ${e.message}`);
      if (typeof code === "string") out["hangs or throws"].push(`${dead.where}: ${code}`);
      if (n.world.hits.length) out["somebody else's touched"].push(`${done ? "after" : "before"} ${dead.where}: ${n.world.hits}`);
      if (code === 1) out["by hand"]++; else out["--stop closes the note"]++;
    }
  }
  show(title, out);
}
await sweepKill("kill -9 at each operation of a run, clean-up included", START);

/** A run that was killed while measuring: everything is "made". */
async function measuring() {
  const r = rig();
  let reached;
  const at = new Promise((d) => (reached = d));
  r.deps.measureStep = () => (reached(), new Promise(() => {}));
  void run(START, r.deps);
  await at;
  Object.assign(r.world, { backend: false, metro: false });
  return later(r);
}
await sweepKill("kill -9 at each operation of --stop after a killed run", STOP, measuring);

// Failed writes. `from` = the first write that fails, `count` = how many fail (Infinity: until the command has ended).
for (const [name, mode, prepare] of process.argv[2] === "kill" ? [] : [["run", START, async () => rig({ installed: false })], ["--stop", STOP, measuring]]) {
  const plain = await prepare();
  let writes = 0;
  rename.fail = (to) => (to === plain.path && writes++, false);
  await run(mode, plain.deps);
  for (const count of [1, 2, 3, Infinity]) {
    const touched = [], wrong = [], codes = {};
    for (let from = 1; from <= writes; from++) {
      const r = await prepare();
      let n = 0;
      rename.fail = (to) => to === r.path && ++n >= from && n < from + count;
      const first = await run(mode, r.deps);
      rename.fail = () => false;
      const last = r.lines.at(-1);
      if (/Left: \.|Not done: \.|undefined|null/.test(r.lines.join("\n"))) wrong.push(`write ${from}: ${last}`);
      if (/^Everything/.test(last) && r.left().length) wrong.push(`write ${from}: ${last} BUT ${r.left()}`);
      strangers(r);
      const next = later(r), status = r.note().stopped;
      const code = await run(STOP, next.deps);
      codes[`first ${first}, note closed ${status === true}, --stop ${code}`] = (codes[`first ${first}, note closed ${status === true}, --stop ${code}`] ?? 0) + 1;
      if (next.world.hits.length) touched.push(`write ${from}: ${next.world.hits.map((h) => h.replace(/FAKE_|shell am |com.anonymous.yaarian|reverse /g, "")).join(", ")}`);
    }
    show(`${name}: ${count} failed write(s) from each of its ${writes} writes`, { "somebody else's touched": touched, "wrong words": wrong, codes });
  }
}
process.exit(0);
