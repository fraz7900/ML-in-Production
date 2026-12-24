// node data/s4-4i-opus-r2/everyday.mjs [part of a name]   What a person reads and must do by hand after each everyday ending.
import fs from "node:fs";
import { rig, run, START, STOP, ok, bad, rename, show } from "./lib.mjs";
const gone = (s) => bad(`adb: device '${s}' not found\n`);
/** The cable of `serial` is out: no list entry, no command; the phone forgets its mappings, the app stays open. */
function unplug(r, serial) {
  for (const k of [...r.world.ports.keys()]) if (k.startsWith(serial)) r.world.ports.delete(k);
  r.out = new Set([...(r.out ?? []), serial]);
}
function wire(r, extra = () => undefined) {
  r.at = (w) => {
    const own = extra(w);
    if (own !== undefined) return own;
    if (w === "devices") return ok(["FAKE_ONE", "FAKE_TWO"].filter((s) => !r.out?.has(s)).map((s) => `${s}\tdevice\n`).join(""));
    const s = /^-s (\S+)/.exec(w)?.[1];
    return s && r.out?.has(s) ? gone(s) : undefined;
  };
}
async function stop(r) {
  const from = r.ops.length;
  r.lines.length = 0;
  const code = await r.stop();
  return { code, acts: r.ops.slice(from).filter((o) => /force-stop|--remove/.test(o)).length, lines: [...r.lines], "still there": r.left() };
}
const cases = {
  async "Ctrl-C at the end, start again"() {
    const r = rig(); wire(r);
    const code = await run(START, r.deps); const lines = [...r.lines]; r.lines.length = 0;
    const second = await run(START, r.deps);
    return { code, lines: lines.slice(-14), "second start": second, left: r.left() };
  },
  async "crash while measuring (kill -9), then --stop"() {
    const r = rig(); wire(r);
    let reached; const at = new Promise((d) => (reached = d));
    r.deps.measureStep = () => (reached(), new Promise(() => {}));
    void run(START, r.deps); await at;
    r.deps = { ...r.deps, lockName: `${r.deps.lockName}-x`, readProcessStartTime: () => null };
    return stop(r);
  },
  async "cable of phone 1 out during the call, Ctrl-C, --stop with it out"() {
    const r = rig(); wire(r, (w) => (w === "measure" ? void unplug(r, "FAKE_ONE") : undefined));
    const code = await run(START, r.deps); const lines = [...r.lines];
    return { code, lines: lines.slice(-14), stop: await stop(r) };
  },
  async "cable of phone 1 out during the call, Ctrl-C, plugged in again, --stop, closed by hand, --stop"() {
    const r = rig(); wire(r, (w) => (w === "measure" ? void unplug(r, "FAKE_ONE") : undefined));
    const code = await run(START, r.deps);
    r.out.clear();
    const first = await stop(r);
    r.world.open.delete("FAKE_ONE");
    return { code, "note": r.note().phones, first, "after closing": await stop(r) };
  },
  async "phone 1 silent during the clean-up, --stop when it answers again"() {
    const r = rig(); let cleaning = false;
    wire(r, (w) => { if (w === "measure") cleaning = true; return cleaning && w.startsWith("-s FAKE_ONE") ? { ...bad(""), timedOut: true } : undefined; });
    const code = await run(START, r.deps); const lines = [...r.lines].slice(-14); cleaning = false;
    return { code, lines, noted: r.note().phones, stop: await stop(r) };
  },
  async "phone 1 silent only while its ports are listed (the app was closed)"() {
    const r = rig(); let cleaning = false;
    wire(r, (w) => { if (w === "measure") cleaning = true; return cleaning && w.startsWith("-s FAKE_ONE reverse --list") ? { ...bad(""), timedOut: true } : undefined; });
    const code = await run(START, r.deps); const lines = [...r.lines].slice(-12); cleaning = false;
    return { code, lines, stop: await stop(r) };
  },
  async "killed during the first install, --stop"() {
    const r = rig({ installed: false }); wire(r);
    let reached; const at = new Promise((d) => (reached = d));
    const before = r.at;
    r.at = (w) => (w.includes(" install ") ? (reached(), new Promise(() => {})) : before(w));
    void run(START, r.deps); await at;
    r.deps = { ...r.deps, lockName: `${r.deps.lockName}-x`, readProcessStartTime: () => null };
    wire(r);
    return stop(r);
  },
  async "--stop while phone 1 is silent, twice, then it answers"() {
    const r = rig(); let silent = true;
    wire(r);
    let reached; const at = new Promise((d) => (reached = d));
    r.deps.measureStep = () => (reached(), new Promise(() => {}));
    void run(START, r.deps); await at;
    r.deps = { ...r.deps, lockName: `${r.deps.lockName}-x`, readProcessStartTime: () => null };
    wire(r, (w) => (silent && w.startsWith("-s FAKE_ONE") ? { ...bad(""), timedOut: true } : undefined));
    const a = await stop(r), b = await stop(r); silent = false;
    return { a, b, c: await stop(r) };
  },
  async "last write of --stop fails"() {
    const r = rig(); wire(r);
    let reached; const at = new Promise((d) => (reached = d));
    r.deps.measureStep = () => (reached(), new Promise(() => {}));
    void run(START, r.deps); await at;
    r.deps = { ...r.deps, lockName: `${r.deps.lockName}-x`, readProcessStartTime: () => null };
    wire(r, (w) => { if (w === "-s FAKE_TWO reverse --remove tcp:17881") rename.fail = (to) => to === r.path; return undefined; });
    const a = await stop(r); rename.fail = () => false;
    return { a, b: await stop(r) };
  },
  async "note unwritable during a whole clean-up, --stop at once"() {
    const r = rig(); wire(r, (w) => { if (w === "measure") rename.fail = (to) => to === r.path; return undefined; });
    const code = await run(START, r.deps); rename.fail = () => false;
    const lines = [...r.lines].slice(-6);
    return { code, lines, stop: await stop(r) };
  },
};
for (const [name, body] of Object.entries(cases)) if (!process.argv[2] || name.includes(process.argv[2])) show(name, await body().catch((e) => `NOT RUN: ${e.stack}`));
void fs;
process.exit(0);
