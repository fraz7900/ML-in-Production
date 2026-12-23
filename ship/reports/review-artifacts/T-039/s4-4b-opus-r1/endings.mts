// Written again from memory, not run. Only the cases of 961 (f1, f3), 962 (g1, g2), 963 (h1, e4) and 964 (i3).
// Usage, from the root of the work folder:
//   node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/s4-4a-opus-r1b/endings.mts <part of a case name>
// The cases ending in _old compare with 75fe23e8. They need old/scripts (the scripts at 75fe23e8), old/package.json,
// old/tsconfig.base.json, old/apps/mobile (empty) and a link old/node_modules; without old/scripts they are skipped.
import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NEW, OLD, byHand, folder, has, left, lines, reap, sleep, stopAndShow, tool, until, upId, world, here } from "./lib.mjs";

const all: Record<string, () => Promise<void>> = {
  // --- 963: a start that outlasts the wait
  async e4_start_longer_than_wait() {
    const w = world("e4"); const f = folder(w);
    const r = tool(w, f, "run", { FAKE_COMPOSE_DELAY: "9" });
    await until(has(w.docker, "at-compose")); process.kill(r.child.pid!, "SIGKILL"); await r.exited;
    await stopAndShow(w, f, { PHONE_TEST_LOCK_WAIT_SECONDS: "2" }); console.log(`   ${left(w, f)}`);
    console.log("   again, normal wait:"); await stopAndShow(w, f); await sleep(3_000); console.log(`   3 s later ${left(w, f)}`);
  },
  // --- 961: foreign LiveKit and the owner file
  async f1_other_folder_started_it() {
    const w = world("f1"); const a = folder(w, "A"); const b = folder(w, "B");
    const r = tool(w, a, "run"); await until(() => r.out().includes("Step 7")); console.log(`   run in A has LiveKit ${upId(w)}`);
    process.kill(r.child.pid!, "SIGKILL"); await r.exited;
    unlinkSync(join(w.docker, "up")); console.log("   the computer or Docker restarts: that container is gone");
    const h = byHand(w, b, ["start"]); await h.exited; console.log(`   by hand in folder B: start\n${lines(h.out())}\n   now up: ${upId(w)}`);
    await stopAndShow(w, a); console.log(`   LiveKit of folder B: ${upId(w)}`); reap(a);
  },
  async f1_other_folder_started_it_old() {
    const w = world("f1old"); const a = folder(w, "A", OLD); const b = folder(w, "B", OLD);
    const r = tool(w, a, "run", {}, OLD); await until(() => r.out().includes("Step 7"));
    process.kill(r.child.pid!, "SIGKILL"); await r.exited; unlinkSync(join(w.docker, "up"));
    const h = byHand(w, b, ["start"]); await h.exited; console.log(`   by hand in B, up: ${upId(w)}`);
    await stopAndShow(w, a, {}, OLD); console.log(`   LiveKit of folder B: ${upId(w)}`); reap(a);
  },
  async f3_compose_directly_in_the_same_folder() {
    const w = world("f3"); const a = folder(w, "A");
    const r = tool(w, a, "run"); await until(() => r.out().includes("Step 7")); process.kill(r.child.pid!, "SIGKILL"); await r.exited;
    writeFileSync(join(w.docker, "up"), `${"f".repeat(64)}\n`); console.log(`   docker compose up by hand, up: ${upId(w)}`);
    await stopAndShow(w, a); console.log(`   that LiveKit: ${upId(w)}`); reap(a);
  },
  // --- 962: Ctrl-C while LiveKit is being stopped, new and old code
  async g1_second_ctrl_c_new() { await secondCtrlC("g1", NEW); },
  async g1_second_ctrl_c_old() { await secondCtrlC("g1old", OLD); },
  async g2_one_ctrl_c_after_failure_new() { await oneCtrlC("g2", NEW); },
  async g2_one_ctrl_c_after_failure_old() { await oneCtrlC("g2old", OLD); },
  // --- 963: a stop that the script refuses
  async h1_logs_cannot_be_saved_new() { await refused("h1", NEW); },
  async h1_logs_cannot_be_saved_old() { await refused("h1old", OLD); },
  // --- 964: the guard is held by a run that is suspended before it has a note
  async i3_suspended_in_step_1() {
    const w = world("i3"); const f = folder(w);
    const a = tool(w, f, "run", { FAKE_PAUSE: "devices" }); await until(has(f, "at-devices")); process.kill(-a.child.pid!, "SIGSTOP");
    await sleep(500);
    const b = tool(w, f, "run"); await b.exited; console.log(`   second run while the first is suspended in step 1:\n${lines(b.out())}`);
    await stopAndShow(w, f);
    process.kill(-a.child.pid!, "SIGCONT"); process.kill(-a.child.pid!, "SIGINT"); await a.exited; console.log(`   ${left(w, f)}`);
  },
};

async function secondCtrlC(name: string, scripts: string) {
  const w = world(name); const f = folder(w, "A", scripts);
  const r = tool(w, f, "run", { FAKE_STOP_DELAY: "2" }, scripts);
  await until(() => r.out().includes("Step 7")); process.kill(-r.child.pid!, "SIGINT");
  await until(has(w.docker, "at-stop")); await sleep(200); process.kill(-r.child.pid!, "SIGINT"); await r.exited;
  console.log(lines(r.out())); await sleep(2_500); console.log(`   2.5 s later ${left(w, f)}`);
}
async function oneCtrlC(name: string, scripts: string) {
  const w = world(name); const f = folder(w, "A", scripts);
  const r = tool(w, f, "run", { FAKE_STOP_DELAY: "2", FAKE_NO_REDIS: "1" }, scripts);
  await until(has(w.docker, "at-stop")); await sleep(200); process.kill(-r.child.pid!, "SIGINT"); await r.exited;
  console.log(lines(r.out())); await sleep(2_500); console.log(`   2.5 s later ${left(w, f)}`);
}
async function refused(name: string, scripts: string) {
  const w = world(name); const f = folder(w, "A", scripts); writeFileSync(join(w.docker, "logs-fail"), "x");
  const r = tool(w, f, "run", {}, scripts); await until(() => r.out().includes("Step 7")); process.kill(-r.child.pid!, "SIGINT"); await r.exited;
  console.log(lines(r.out()));
  if (scripts === NEW) { await stopAndShow(w, f); await stopAndShow(w, f); }
  else { const h = byHand(w, f, ["stop"]); await h.exited; console.log(`   the command that the screen names:\n${lines(h.out())}`); }
  console.log(`   ${left(w, f)}`);
}

const filter = process.argv[2] ?? "";
if (!existsSync(join(here, "bin/docker"))) throw new Error("bin/docker is missing: the real docker would be called");
for (const [name, fn] of Object.entries(all).filter(([n]) => n.includes(filter))) {
  console.log(`\n### ${name}`);
  if (name.endsWith("_old") && !existsSync(OLD)) { console.log("   skipped: no old/scripts"); continue; }
  await fn().catch((e: unknown) => { console.log(`   PROBE FAILED ${String(e)}`); });
}
process.exit(0);
