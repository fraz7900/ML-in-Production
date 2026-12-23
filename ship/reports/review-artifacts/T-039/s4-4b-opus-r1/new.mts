// New cases of the S4.4b review. Stand-ins only (bin/). Usage, from the root of the work folder:
//   REAL_NODE=$(command -v node) FAKE_METRO_PORT=28101 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs \
//     data/s4-4b-opus-r1/new.mts <regular expression on the case name>
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NEW, byHand, folder, has, here, left, lines, reap, scriptPid, sleep, stopAndShow, tool, until, up, upId, world, type World } from "./lib.mjs";

const flag = (w: World, n: string) => writeFileSync(join(w.docker, n), "x");
const off = (w: World, n: string) => unlinkSync(join(w.docker, n));
const note = (w: World) => (existsSync(`${w.lock}.owner`) ? readFileSync(`${w.lock}.owner`, "utf8").trim().replace(/^(.{4})\S*( .{8}).*$/, "$1..$2") : "none");
const calls = (w: World) => readFileSync(join(w.docker, "docker.log"), "utf8").split("\n").filter((l) => /^(compose|stop)/.test(l)).map((l) => l.replace(/^compose .*?(create|up) .*/, "compose $1").replace(/^stop (.{8}).*/, "stop $1")).join(", ");
const show = (r: { out: () => string }) => console.log(lines(r.out()));

async function toStep7(w: World, f: string) {
  const r = tool(w, f, "run"); await until(() => r.out().includes("Step 7") || r.ended()); return r;
}
/** The start is refused by the script. What does the screen say, does --stop lead out, and does the next run work? */
async function refusedStart(name: string, prepare: (w: World) => void) {
  const w = world(name); const f = folder(w); prepare(w);
  const r = tool(w, f, "run"); await r.exited; show(r); console.log(`   ${left(w, f)}`);
  const h = byHand(w, f, ["start"]); await h.exited; console.log(`   the script by hand says:\n${lines(h.out())}`);
  if (up(w)) { const s = byHand(w, f, ["stop"]); await s.exited; }
  const again = tool(w, f, "run"); await again.exited; console.log(`   the next run:\n${lines(again.out())}`);
}
/** Everything of the tool dies at a moment of the start; the docker client may live on. */
async function dies(name: string, extra: Record<string, string>, at: (w: World) => () => boolean, whom: "tool" | "both", oldContainer: boolean) {
  const w = world(name); const f = folder(w);
  if (oldContainer) writeFileSync(join(w.docker, "cid"), `${"d".repeat(64)}\n`);
  const r = tool(w, f, "run", extra); await until(at(w)); await sleep(150);
  const s = scriptPid(f);
  process.kill(r.child.pid!, "SIGKILL"); if (whom === "both" && s) process.kill(s, "SIGKILL");
  await r.exited; console.log(`   killed ${whom}; note ${note(w)}; up ${upId(w)}`);
  await stopAndShow(w, f); await sleep(2_500); console.log(`   2.5 s later: LiveKit ${upId(w)}; note ${note(w)}; ${calls(w)}`);
}

const all: Record<string, () => Promise<void>> = {
  async a1_note_lost_during_the_run() {
    const w = world("a1"); const f = folder(w); const r = await toStep7(w, f);
    unlinkSync(`${w.lock}.owner`); process.kill(-r.child.pid!, "SIGINT"); await r.exited; show(r); console.log(`   ${left(w, f)}`);
    await stopAndShow(w, f); const n = tool(w, f, "run"); await n.exited; console.log(`   the next run:\n${lines(n.out())}`);
  },
  async a2_note_lost_after_a_crash() {
    const w = world("a2"); const f = folder(w); const r = await toStep7(w, f);
    process.kill(r.child.pid!, "SIGKILL"); await r.exited; unlinkSync(`${w.lock}.owner`); await stopAndShow(w, f); console.log(`   ${left(w, f)}`); reap(f);
  },
  async a3_note_broken_or_of_another() {
    for (const [what, text] of [["empty", ""], ["binary", "\u0000\u0001\n"], ["other owner, our container", `${"9".repeat(32)} ID\n`], ["our owner, no id", "OWNER\n"], ["our owner, id and more", "OWNER ID x\n"], ["our owner, id, no line end", "OWNER ID"]] as const) {
      const w = world(`a3-${what.replace(/\W/g, "")}`); const f = folder(w); const r = await toStep7(w, f);
      const [owner, id] = readFileSync(`${w.lock}.owner`, "utf8").trim().split(" ") as [string, string];
      process.kill(r.child.pid!, "SIGKILL"); await r.exited;
      writeFileSync(`${w.lock}.owner`, text.replace("OWNER", owner).replace("ID", id));
      const s = tool(w, f, "stop"); await s.exited; console.log(`   ${what}: LiveKit ${up(w) ? "UP" : "down"}; ${s.out().split("\n").filter((l) => /LiveKit/.test(l)).join(" / ")}`); reap(f);
    }
  },
  async a4_note_or_lock_cannot_be_written() {
    const w = world("a4"); const f = folder(w); mkdirSync(`${w.lock}.owner`);
    const r = tool(w, f, "run"); await r.exited; console.log(`   the note is a folder:\n${lines(r.out())}\n   ${left(w, f)}; ${calls(w)}`);
    const w2 = world("a4b"); const f2 = folder(w2); w2.lock = join(w2.dir, "nowhere", "lock");
    const r2 = tool(w2, f2, "run"); await r2.exited; console.log(`   the lock cannot be opened:\n${lines(r2.out())}\n   ${left(w2, f2)}`);
  },
  async a5_same_container_started_again_directly() {
    const w = world("a5"); const f = folder(w); const r = await toStep7(w, f); process.kill(r.child.pid!, "SIGKILL"); await r.exited;
    off(w, "up"); writeFileSync(join(w.docker, "up"), readFileSync(join(w.docker, "cid"))); console.log(`   computer restarts, docker compose up directly, same container ${upId(w)}`);
    await stopAndShow(w, f); console.log(`   LiveKit ${upId(w)}`); reap(f);
  },
  async a6_same_container_started_again_by_the_script_in_B() {
    const w = world("a6"); const f = folder(w); const b = folder(w, "B"); const r = await toStep7(w, f); process.kill(r.child.pid!, "SIGKILL"); await r.exited;
    off(w, "up"); const h = byHand(w, b, ["start"]); await h.exited; show(h); await stopAndShow(w, f); console.log(`   LiveKit ${upId(w)}; ${calls(w)}`); reap(f);
  },
  async a7_docker_stop_fails() {
    const w = world("a7"); const f = folder(w); const r = await toStep7(w, f); flag(w, "stop-fail"); process.kill(-r.child.pid!, "SIGINT"); await r.exited; show(r);
    await stopAndShow(w, f); off(w, "stop-fail"); await stopAndShow(w, f); console.log(`   ${left(w, f)}`);
  },
  async b1_unexpected_image() { await refusedStart("b1", (w) => flag(w, "old-image")); },
  async b2_unexpected_config() { await refusedStart("b2", (w) => flag(w, "old-config")); },
  async b3_not_healthy() { await refusedStart("b3", (w) => flag(w, "unhealthy")); },
  async b4_a_second_stopped_container() {
    await refusedStart("b4", (w) => { writeFileSync(join(w.docker, "cid"), `${"d".repeat(64)}\n`); writeFileSync(join(w.docker, "extra"), `${"e".repeat(64)}\n`); });
  },
  async b5_docker_off() { await refusedStart("b5", (w) => flag(w, "docker-off")); },
  async c1_tool_dies_in_create() { await dies("c1", { FAKE_CREATE_DELAY: "2" }, (w) => has(w.docker, "at-create"), "tool", false); },
  async c2_both_die_in_create() { await dies("c2", { FAKE_CREATE_DELAY: "2" }, (w) => has(w.docker, "at-create"), "both", false); },
  async c3_both_die_after_create_before_note() { await dies("c3", { FAKE_AFTER_CREATE_DELAY: "2" }, (w) => has(w.docker, "cid"), "both", false); },
  async c4_tool_dies_in_up() { await dies("c4", { FAKE_COMPOSE_DELAY: "2" }, (w) => has(w.docker, "at-compose"), "tool", false); },
  async c5_both_die_in_up() { await dies("c5", { FAKE_COMPOSE_DELAY: "2" }, (w) => has(w.docker, "at-compose"), "both", false); },
  async c6_both_die_in_up_old_container() { await dies("c6", { FAKE_COMPOSE_DELAY: "2" }, (w) => has(w.docker, "at-compose"), "both", true); },
  async c7_both_die_while_waiting_for_health() { await dies("c7", { FAKE_HEALTH_DELAY: "2" }, (w) => has(w.docker, "up"), "both", true); },
  async c8_ctrl_c_in_create_and_up() {
    for (const [what, extra, file] of [["create", { FAKE_CREATE_DELAY: "2" }, "at-create"], ["up", { FAKE_HEALTH_DELAY: "2" }, "up"]] as const) {
      const w = world(`c8${what}`); const f = folder(w); const r = tool(w, f, "run", extra); await until(has(w.docker, file)); await sleep(100);
      process.kill(-r.child.pid!, "SIGINT"); await r.exited; console.log(`   Ctrl-C in ${what}:`); show(r); await sleep(2_200); console.log(`   ${left(w, f)}; ${calls(w)}`);
    }
  },
  async d1_ctrl_c_during_stop_command() {
    const w = world("d1"); const f = folder(w); const r = await toStep7(w, f); process.kill(r.child.pid!, "SIGKILL"); await r.exited;
    const s = tool(w, f, "stop", { FAKE_STOP_DELAY: "2" }); await until(has(w.docker, "at-stop")); process.kill(-s.child.pid!, "SIGINT"); await s.exited; show(s); console.log(`   ${left(w, f)}`); reap(f);
  },
  async d2_ctrl_c_before_the_wait_begins() {
    const w = world("d2"); const f = folder(w); const r = tool(w, f, "run", { FAKE_COMPOSE_DELAY: "8" });
    await until(has(w.docker, "at-compose")); process.kill(r.child.pid!, "SIGKILL"); await r.exited;
    const s = tool(w, f, "stop"); await until(() => s.out().includes("still starting")); const t = performance.now(); process.kill(-s.child.pid!, "SIGINT"); await s.exited;
    console.log(`   ended ${Math.round(performance.now() - t)} ms after Ctrl-C`); show(s); await stopAndShow(w, f); console.log(`   ${left(w, f)}`);
  },
  async e1_by_hand() {
    const w = world("e1"); const f = folder(w); writeFileSync(`${w.lock}.owner`, "old note\n");
    for (const args of [["start"], ["start"], ["check"], ["stop"], ["stop"]]) { const h = byHand(w, f, args); const code = await h.exited; console.log(`   ${args[0]} -> ${code}; note ${note(w)}\n${lines(h.out()).replaceAll(w.dir, "<dir>")}`); }
    console.log(`   ${calls(w)}`);
  },
};

if (!existsSync(join(here, "bin/docker")) || !process.env.REAL_NODE) throw new Error("bin/docker or REAL_NODE is missing");
const wanted = new RegExp(process.argv[2] ?? ".");
void NEW;
for (const [name, fn] of Object.entries(all).filter(([n]) => wanted.test(n))) {
  console.log(`\n### ${name}`);
  await fn().catch((e: unknown) => { console.log(`   PROBE FAILED ${String(e)}`); });
}
process.exit(0);
