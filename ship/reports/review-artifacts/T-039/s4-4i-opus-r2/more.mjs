// node data/s4-4i-opus-r2/more.mjs   Neighbour cases of the findings: late answers, 1461 with the real order, Metro's file, an old note, a phone that is not ready.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { dir, rig, run, START, STOP, ok, bad, show, phonesMod, cleanup } from "./lib.mjs";
const servers = await import("../../projects/yaarian/scripts/phone-test-servers.ts");
const real = globalThis.setTimeout;
const wait = (ms) => new Promise((d) => real(d, ms));
const timedOut = () => ({ ...bad(""), timedOut: true });

{ // Every command of the clean-up in turn runs out of time but still reaches the phone. A stranger then takes the ports; --stop.
  const plain = rig(); let from = 0;
  plain.at = (w, k) => { if (w === "measure") from = k; };
  await run(START, plain.deps);
  const wrong = [], handwork = {};
  for (let i = from + 1; i <= plain.ops.length; i++) {
    const r = rig();
    r.at = (w, k) => (k === i && w.startsWith("-s ") ? (r.effect(w.split(" ")), timedOut()) : undefined);
    if (!plain.ops[i - 1].startsWith("-s ")) continue;
    await run(START, r.deps);
    for (const p of [8081, 17880, 17881]) for (const s of ["FAKE_ONE", "FAKE_TWO"]) { const k = `${s} tcp:${p}`; if (!r.world.ports.has(k)) { r.world.ports.set(k, `tcp:${p}`); r.world.foreign.add(k); } }
    const code = await r.stop();
    if (r.world.hits.length) wrong.push(`${plain.ops[i - 1]}: ${r.world.hits}`);
    const last = r.lines.at(-1); handwork[`${code}: ${last.slice(0, 90)}`] = (handwork[`${code}: ${last.slice(0, 90)}`] ?? 0) + 1;
  }
  show("a late answer at each phone command of the clean-up", { "somebody else's touched": wrong, "--stop ends": handwork });
}
{ // A mapping whose answer was lost, while another program took the port at the same moment.
  const r = rig();
  r.at = (w) => { if (w === "-s FAKE_ONE reverse --no-rebind tcp:8081 tcp:8081") { r.world.ports.set("FAKE_ONE tcp:8081", "tcp:8081"); r.world.foreign.add("FAKE_ONE tcp:8081"); return bad("adb: error: closed\n"); } return undefined; };
  const code = await run(START, r.deps);
  show("an uncertain mapping that is somebody else's (the run itself removes it)", { code, hits: r.world.hits });
}
{ // The phone is there but not ready, or adb lists nothing: is anything touched, does the note stay?
  for (const [name, devices] of [["offline", "FAKE_ONE\toffline\nFAKE_TWO\tdevice\n"], ["adb devices fails", null]]) {
    const r = rig(); let reached; const at = new Promise((d) => (reached = d));
    r.deps.measureStep = () => (reached(), new Promise(() => {}));
    void run(START, r.deps); await at;
    r.deps = { ...r.deps, lockName: `${r.deps.lockName}-x`, readProcessStartTime: () => null };
    r.at = (w) => (w === "devices" ? (devices === null ? bad() : ok(devices)) : undefined);
    r.lines.length = 0;
    const code = await run(STOP, r.deps), lines = r.lines.splice(0).slice(-5);
    r.at = () => undefined;
    show(`--stop: ${name}`, { code, lines, "then all is well": await run(STOP, r.deps), left: r.left().filter((x) => !/backend|metro/.test(x)) });
  }
}
{ // pidof as a phone may answer it.
  const phone = () => ({ version: 1, startedAt: "2026-12-23T00:00:00Z", phoneSalt: "0".repeat(32), phones: [{ fingerprint: phonesMod.phoneFingerprint("0".repeat(32), "FAKE_ONE"), appOpened: true, appState: "closing", reversePorts: [] }] });
  const out = {};
  for (const [name, answer] of [["1, nothing", bad("")], ["0, nothing", ok("")], ["0, number", ok("4711\n")], ["127, not found", bad("/system/bin/sh: pidof: inaccessible or not found\n", 127)], ["1, cable out", bad("adb: device 'FAKE_ONE' not found\n")], ["1, warning of adb", bad("* daemon started successfully\n")], ["timed out", timedOut()]]) {
    const r = rig(); cleanup.writeRunNote(r.path, phone()); r.dead = true;
    r.at = (w) => (w.includes("pidof") ? answer : undefined);
    out[name] = await run(STOP, r.deps) === 0 ? "counts as closed" : "by hand";
  }
  show("answers of pidof", out);
}
{ // Metro's file: not writable while an older one is there; and Metro that ends early, with and without a writable file.
  const folder = mkdtempSync(join(dir, "metro-")), old = join(folder, "phone-test-metro.log");
  writeFileSync(old, "of an earlier run\n"); chmodSync(old, 0o400);
  const r = rig();
  r.deps.metroLogPath = old;
  const probe = createServer().listen(0, "127.0.0.1"); await new Promise((d) => probe.once("listening", d)); const port = probe.address().port; await new Promise((d) => probe.close(d));
  const bin = join(folder, "metro"); writeFileSync(bin, "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  r.deps.startMetro = (o) => servers.startMetroProcess(port, { ...o, metroBin: bin });
  await run(START, r.deps); const a = r.lines.find((l) => l.startsWith("Step 4"));
  const s = rig(); s.deps.metroLogPath = join(folder, "fresh.log"); s.deps.startMetro = r.deps.startMetro;
  await run(START, s.deps);
  show("1464 Metro ends early", { "old file, not writable": a, "writable": s.lines.find((l) => l.startsWith("Step 4")), "file there": existsSync(join(folder, "fresh.log")) });
  void mkdirSync; void wait;
}
process.exit(0);
