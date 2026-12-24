// node data/s4-4i-opus-r1/cases.mjs   The named findings one by one, and the sentences around them.
import { rig, run, START, STOP, ok, bad, show, main, phonesMod } from "./lib.mjs";
const realTimeout = globalThis.setTimeout;
const tick = (ms = 20) => new Promise((d) => realTimeout(d, ms));

for (const [name, target] of [["same target", "tcp:8081"], ["other target", "tcp:9999"]]) { // 1341
  const r = rig();
  r.at = (w) => { if (w.startsWith("-s FAKE_ONE reverse --no-rebind tcp:3000")) { r.world.ports.set("FAKE_ONE tcp:8081", target); r.world.foreign.add("FAKE_ONE tcp:8081"); } };
  const code = await run(START, r.deps);
  const kept = r.world.ports.get("FAKE_ONE tcp:8081");
  const inNote = r.note().phones;
  const stop = await r.stop();
  show(`1341 ${name}`, { code, kept, inNote, stop, keptAfterStop: r.world.ports.get("FAKE_ONE tcp:8081"), left: r.left(), lines: r.lines });
}
{ // 1341, the other side: the answer to a mapping is lost although it was made. It is ours and must go.
  const r = rig();
  r.at = (w) => { if (w.startsWith("-s FAKE_ONE reverse --no-rebind tcp:8081")) { r.world.ports.set("FAKE_ONE tcp:8081", "tcp:8081"); return { ...bad(""), timedOut: true }; } return undefined; };
  const code = await run(START, r.deps);
  show("1341 lost answer to a mapping", { code, left: r.left(), last: r.lines.slice(-6) });
}
{ // 1342, 1322: a removal is on its way when the time of its step is up.
  const world = undefined, lockName = `opus-late-${process.pid}`;
  const r = rig({ world, lockName });
  r.deps.adbWaitMs = 65_000;
  let expire, land;
  globalThis.setTimeout = (fn, ms, ...rest) => { if (ms === main.ADB_CLEANUP_TIMEOUT_MS) expire = fn; return realTimeout(fn, ms, ...rest); };
  r.at = (w) => (land || w !== "-s FAKE_ONE reverse --remove tcp:3000" ? undefined
    : new Promise((done) => { land = () => done(r.effect(["-s", "FAKE_ONE", "reverse", "--remove", "tcp:3000"])); expire(); }));
  let ended = false;
  const running = run(START, r.deps).then((c) => ((ended = true), c));
  while (!land) await tick();
  await tick(100);
  const other = rig({ world: r.world, lockName });
  const start2 = await run(START, other.deps);
  const stop2 = await run(STOP, other.deps);
  const sameFolder = await run(STOP, { ...r.deps, print: (l) => other.lines.push(`(same folder) ${l}`) });
  r.interrupt(); r.interrupt(); r.interrupt();
  const still = !ended;
  land();
  const code = await running;
  globalThis.setTimeout = realTimeout;
  const next = rig({ world: r.world, lockName });
  const stop = await r.stop();
  const after = await run(START, next.deps);
  show("1342 a removal on its way", { "while it is out": { start2, stop2, sameFolder, said: other.lines, touched: other.ops, still }, code, lines: r.lines.slice(-14), stop, after, left: r.left() });
}
{ // 1343: an old note of folder A, and a newer run from folder B on the same phones.
  const lockName = `opus-two-${process.pid}`;
  const a = rig({ lockName });
  let reached;
  const at = new Promise((d) => (reached = d));
  a.deps.measureStep = () => (reached(), new Promise(() => {}));
  a.deps.lockName = `${lockName}-crashed`;
  void run(START, a.deps); await at;
  Object.assign(a.world, { lk: null, metro: false, backend: false }); a.world.ports.clear(); a.world.open.clear(); a.world.db.clear();
  a.deps = { ...a.deps, lockName, readProcessStartTime: () => null };
  a.ops.length = 0; a.lines.length = 0;
  const b = rig({ world: a.world, lockName });
  let end; const inB = new Promise((d) => (reached = d));
  b.deps.measureStep = () => (reached(), new Promise((d) => (end = () => d("not_measured"))));
  const running = run(START, b.deps); await inB;
  const before = a.world.ports.size;
  const whileB = await run(STOP, a.deps);
  const startA = await run(START, a.deps);
  show("1343 while B runs", { whileB, startA, before, after: a.world.ports.size, open: a.world.open.size, ops: a.ops, lines: a.lines });
  end(); await running;
  a.lines.length = 0; a.ops.length = 0;
  show("1343 after B has ended", { code: await run(STOP, a.deps), ops: a.ops, lines: a.lines });
}
{ // 1345
  const r = rig();
  r.at = (w) => { if (w.startsWith("CREATE")) throw new Error("Connection terminated unexpectedly"); };
  const code = await run(START, r.deps);
  const note = r.note().database !== undefined;
  r.at = () => undefined;
  const seen = r.lines.splice(0);
  show("1345 lost answer to CREATE", { code, note, there: r.world.db.size, seen, stop: await r.stop(), then: r.lines, after: r.world.db.size });
}
{ // 1345, the other side: Postgres answered No. Nothing was made.
  const r = rig();
  r.at = (w) => { if (w.startsWith("CREATE")) { r.world.db.clear(); throw Object.assign(new Error("source database \"template1\" is being accessed by other users"), { code: "55006", severity: "ERROR" }); } };
  const code = await run(START, r.deps);
  show("1345 a plain No to CREATE (SQLSTATE 55006)", { code, lines: r.lines });
}
{ // 1346
  const stderr = "WARNING: saved log contains 2 line(s) matching a token — do not share this file: x\nERROR: docker stop did not finish; container 0123456789ab may still run.";
  const r = rig();
  r.at = (w) => (w === "livekit stop" ? bad(stderr) : undefined);
  const code = await run(START, r.deps);
  const seen = r.lines.splice(0).slice(-9);
  show("1346", { code, seen, stop: await r.stop(), then: r.lines });
}
{ // 1347 and the way out
  const r = rig({ lockName: "x".repeat(300) });
  show("1347", { start: await run(START, r.deps), stop: await run(STOP, r.deps), lines: r.lines });
}
{ // 1323: Ctrl-C twice during an install.
  const r = rig({ installed: false });
  let finish; const begun = new Promise((d) => { r.at = (w) => (w.includes(" install ") ? (d(), new Promise((f) => (finish = f))) : undefined); });
  const running = run(START, r.deps); await begun; await tick();
  r.interrupt(); r.interrupt(); await tick();
  const seen = r.lines.slice(-3);
  finish({ ...bad(""), timedOut: true });
  show("1323", { seen, code: await running, after: r.lines.slice(r.lines.indexOf(seen.at(-1)) + 1), left: r.left() });
}
{ // 1324, 1348
  for (const apiLevel of ["24", "28", "29", "30", "34", ""]) {
    const sent = [];
    const said = await phonesMod.prepareAppOnPhone("adb", { index: 1, serial: "S", androidVersion: "x", apiLevel, abi: "x" }, "a.apk", async (_a, args) => (sent.push(args.slice(2).join(" ")), ok(args.includes("list") ? "package:com.anonymous.yaarian\n" : "", args.includes("start") ? "Error: no\n" : "")));
    console.log(JSON.stringify(apiLevel), sent[0], apiLevel === "34" ? said : "");
  }
}
{ // A suspended or lost run of ANOTHER folder: what does this folder tell the person, in its circle?
  const lockName = `opus-lost-${process.pid}`;
  const lost = rig({ lockName });
  let reached; const at = new Promise((d) => (reached = d));
  lost.deps.measureStep = () => (reached(), new Promise(() => {}));
  void run(START, lost.deps); await at;
  const here = rig({ lockName });
  const { writeRunNote } = await import("../../projects/yaarian/scripts/phone-test-cleanup.ts");
  writeRunNote(here.path, { version: 1, startedAt: new Date(0).toISOString(), livekitStarted: true, livekitOwner: "a".repeat(32) });
  here.dead = true;
  const codes = [await run(START, here.deps), await run(STOP, here.deps), await run(START, here.deps)];
  show("lost run elsewhere and an open note here", { codes, lines: here.lines });
}
process.exit(0);
