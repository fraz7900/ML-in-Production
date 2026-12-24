// node data/s4-4i-opus-r1/writes.mjs   1344 and its wider form: one failed write, or all from one on, at EVERY write of a run and of --stop.
import { rig, run, START, STOP, rename, show } from "./lib.mjs";

/** A run that is killed while it measures: everything is there, the note is open. */
async function crashed() {
  const r = rig();
  let reached;
  const measuring = new Promise((d) => (reached = d));
  r.deps.measureStep = () => (reached(), new Promise(() => {}));
  void run(START, r.deps);
  await measuring;
  r.hooks.clear();
  // As after kill -9: the lock is gone, the processes stay, the note stays.
  r.deps = { ...r.deps, lockName: `${r.deps.lockName}-after` };
  r.dead = false;
  r.deps.readProcessStartTime = () => null;
  r.lines.length = 0;
  r.ops.length = 0;
  return r;
}
const fails = (r, k, forever) => {
  let n = 0;
  rename.fail = (to) => to === r.path && (++n, forever ? n >= k : n === k);
  return () => { rename.fail = () => false; return n; };
};
const acts = (ops) => ops.filter((o) => /force-stop|--remove|^drop|livekit stop/.test(o)).map((o) => o.replace("com.anonymous.yaarian", "").trim());

const plain = await crashed();
const count = fails(plain, Infinity, false);
const code = await run(STOP, plain.deps);
const writes = count();
show("plain --stop after a crash", { code, writes, left: plain.left(), acts: acts(plain.ops), lines: plain.lines });

for (const forever of [false, true]) {
  const table = [];
  for (let k = 1; k <= writes; k++) {
    const r = await crashed();
    const mend = fails(r, k, forever);
    const first = await run(STOP, r.deps);
    mend();
    const did = acts(r.ops);
    const said = r.lines.filter((l) => /note/.test(l));
    const last = r.lines.at(-1);
    // Between: the person opens the app by hand and maps 8081 for something else, the same way.
    for (const key of ["FAKE_ONE tcp:8081"]) if (!r.world.ports.has(key)) { r.world.ports.set(key, "tcp:8081"); r.world.foreign.add(key); }
    r.ops.length = 0; r.lines.length = 0;
    const again = await run(STOP, r.deps);
    const twice = acts(r.ops).filter((o) => did.includes(o) && !/^drop|livekit/.test(o));
    table.push({ k, first, acts: did.length, said: said.map((l) => l.slice(0, 260)), last, again, twice, left: r.left(), "8081 of somebody else": r.world.foreign.size ? "kept" : (did.includes("-s FAKE_ONE reverse --remove tcp:8081") ? "removed" : "was ours") });
  }
  show(forever ? "every write from the k-th on fails" : "only the k-th write fails", table);
}

{ // One failed write at each write of a RUN, then --stop: nothing that was not used is touched, nothing is left.
  const p = rig();
  const c = fails(p, Infinity, false);
  await run(START, p.deps);
  const total = c(), odd = [];
  for (let k = 1; k <= total; k++) {
    const r = rig();
    const mend = fails(r, k, false);
    const first = await run(START, r.deps);
    mend();
    const last = r.lines.at(-1), open = r.note().stopped !== true, leftNow = r.left();
    const from = r.ops.length;
    const again = await r.stop();
    const later = acts(r.ops.slice(from)).filter((o) => /force-stop|--remove/.test(o));
    if (leftNow.length || again !== 0 || later.length || r.left().length || !/^(Everything|Not everything|Nothing)/.test(last)) odd.push({ k, first, last, open, leftNow, again, later });
  }
  show(`one failed write at each of ${total} writes of a run: what is not plain`, odd);
}
process.exit(0);
