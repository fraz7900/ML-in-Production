// node data/s4-4i-opus-r1/hang.mjs   How long does an adb that stops answering keep the lock, and what does the person read meanwhile?
// Time runs 1000 times faster: setTimeout(ms) fires after ms/1000. An adb call ends after its own 60 s limit, as the real runner does.
const real = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms = 0, ...rest) => real(fn, ms >= 1000 ? ms / 1000 : ms, ...rest);
const { rig, run, START, STOP, bad, show } = await import("./lib.mjs");
const hung = (r) => new Promise((d) => globalThis.setTimeout(() => d({ ...bad(""), timedOut: true }), 62_000));

for (const [name, cleaning] of [["adb hangs from Ctrl-C at 'Ready' on", "measure"], ["adb hangs during step 6 of phone 1, Ctrl-C there", "-s FAKE_ONE shell am start"]]) {
  const r = rig();
  r.deps.adbWaitMs = 65_000;
  let from, dead = false;
  const timed = [];
  r.deps.print = (l) => { r.lines.push(l); timed.push([from ? Math.round(performance.now() - from) : 0, l.slice(0, 150)]); };
  r.at = (w) => {
    if (dead && !/^(devices|livekit|DROP|metro|drop)/.test(w)) return hung(r);
    if (w.startsWith(cleaning)) { dead = true; from = performance.now(); real(() => r.interrupt(), 0); return cleaning === "measure" ? new Promise((d) => real(d, 1)) : hung(r); }
    return undefined;
  };
  const code = await run(START, r.deps);
  const total = Math.round(performance.now() - from);
  const after = timed.filter(([t], i) => t > 0 || i > timed.findIndex(([, l]) => l.startsWith("Stopping")) - 1).slice(-24);
  let gap = 0, last = 0;
  for (const [t] of after) { gap = Math.max(gap, t - last); last = t; }
  show(name, { code, "about seconds until the lock is free": total, "longest silence, s": gap, screen: after.map(([t, l]) => `${t} s  ${l}`) });
}
{ // --stop with an adb that answers `devices` and nothing else.
  const r = rig();
  let reached; const at = new Promise((d) => (reached = d));
  r.deps.measureStep = () => (reached(), new Promise(() => {}));
  void run(START, r.deps); await at;
  r.hooks.clear();
  r.lines.length = 0;
  const from = performance.now(), timed = [];
  r.at = (w) => (w.startsWith("-s") ? hung(r) : undefined);
  const code = await run(STOP, { ...r.deps, lockName: "opus-hang", readProcessStartTime: () => null, print: (l) => timed.push(`${Math.round(performance.now() - from)} s  ${l.slice(0, 170)}`) });
  show("--stop while each phone command hangs", { code, screen: timed });
}
process.exit(0);
