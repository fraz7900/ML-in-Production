// S4.4e review: more refused starts, old notes, and a sample of the endings. Stand-ins only (bin2/, bin/).
//   REAL_NODE=<node> FAKE_METRO_PORT=<port> node --import .../tsx/dist/loader.mjs data/s4-4e-opus-r1/more.mts <regular expression>
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { byHand, folder, has, here, left, lines, reap, sleep, stopAndShow, tool, until, up, upId, world, type World } from "./lib.mjs";

const flag = (w: World, n: string, text = "x") => writeFileSync(join(w.docker, n), text);
const off = (w: World, n: string) => { if (existsSync(join(w.docker, n))) unlinkSync(join(w.docker, n)); };
const once = async (w: World, f: string, mode: "run" | "stop" = "run") => { const r = tool(w, f, mode); await r.exited; console.log(lines(r.out())); };

/** The run waits for Ctrl-C at step 7 once it works. */
async function works(w: World, f: string) {
  const r = tool(w, f, "run"); await until(() => r.out().includes("Step 7") || r.ended());
  const ok = r.out().includes("Step 2: start LiveKit ... done"); if (!r.ended()) process.kill(-r.child.pid!, "SIGINT"); await r.exited;
  console.log(`   the next run starts LiveKit: ${ok}; ${left(w, f)}`);
}

const all: Record<string, () => Promise<void>> = {
  async b6_container_ends_at_once() { const w = world("b6"); const f = folder(w); flag(w, "exits"); await once(w, f); console.log(`   ${left(w, f)}`); await once(w, f); },
  async b7_image_cannot_be_fetched() { const w = world("b7"); const f = folder(w); flag(w, "no-image"); await once(w, f); console.log(`   ${left(w, f)}`); },
  async b8_the_named_command_leads_out() {
    const w = world("b8"); const f = folder(w); flag(w, "old-image"); await once(w, f);
    off(w, "cid"); off(w, "old-image"); console.log("   docker rm <id> (stand-in: container and its image gone)"); await works(w, f);
  },
  async b9_old_container_runs_already() {
    const w = world("b9"); const f = folder(w); flag(w, "old-image"); const h = byHand(w, f, ["start"]); await h.exited;
    console.log(`   started by hand, refused, up: ${upId(w)}\n${lines(h.out())}`); await once(w, f); console.log(`   ${left(w, f)}`);
  },
  async n1_old_note_nothing_runs() { await oldNote("n1", false); },
  async n2_old_note_something_runs() { await oldNote("n2", true); },
};

async function oldNote(name: string, running: boolean) {
  const w = world(name); const f = folder(w); const r = tool(w, f, "run"); await until(() => r.out().includes("Step 7"));
  process.kill(r.child.pid!, "SIGKILL"); await r.exited;
  const np = join(f, "data", "phone-call-test.json"); const note = JSON.parse(readFileSync(np, "utf8")) as Record<string, unknown>;
  delete note.livekitOwner; writeFileSync(np, JSON.stringify(note)); if (!running) off(w, "up");
  await stopAndShow(w, f); console.log(`   ${left(w, f)}`); await stopAndShow(w, f); await works(w, f);
  if (up(w)) { const h = byHand(w, f, ["stop"]); await h.exited; console.log(`   by hand stop: up ${upId(w)}`); await works(w, f); } reap(f);
}

const moments: Array<[string, Record<string, string>, (w: World, f: string, out: () => string) => () => boolean]> = [
  ["1 devices", { FAKE_PAUSE: "devices", FAKE_PAUSE_SECONDS: "1" }, (_w, f) => has(f, "at-devices")],
  ["2 create", { FAKE_CREATE_DELAY: "1" }, (w) => has(w.docker, "at-create")],
  ["2 up", { FAKE_HEALTH_DELAY: "1" }, (w) => has(w.docker, "up")],
  ["3 backend", { FAKE_BACKEND: "never" }, (_w, f) => has(f, "backend.pid")],
  ["4 Metro", { FAKE_METRO: "never" }, (_w, f) => has(f, "metro.pid")],
  ["5 ports", { FAKE_PAUSE: "add_8081", FAKE_PAUSE_SECONDS: "1" }, (_w, f) => has(f, "at-add_8081")],
  ["6 app", { FAKE_PAUSE: "open", FAKE_PAUSE_SECONDS: "1" }, (_w, f) => has(f, "at-open")],
  ["7 watch", {}, (_w, _f, out) => () => out().includes("Step 7")],
];
for (const sig of ["SIGKILL", "SIGHUP", "SIGINT"] as const) {
  all[`z_${sig}`] = async () => {
    for (const [name, extra, at] of moments) {
      const w = world(`z${sig}${name.replace(/\W/g, "")}`); const f = folder(w); const r = tool(w, f, "run", extra);
      const reached = await until(at(w, f, r.out)); await sleep(100);
      process.kill(sig === "SIGKILL" ? r.child.pid! : -r.child.pid!, sig); await r.exited;
      const s = tool(w, f, "stop"); await s.exited; await sleep(1_300);
      const now = left(w, f); const clean = !/ALIVE|LEFT|UP|phones \[[^\]]/.test(now);
      console.log(`${clean && reached ? "clean" : "LOOK "} ${sig} ${name}: ${now}; --stop ${s.out().trim().split("\n").at(-1)}`); if (!clean) { console.log(lines(r.out() + s.out())); reap(f); }
    }
  };
}

if (!existsSync(join(here, "bin/docker")) || !process.env.REAL_NODE) throw new Error("bin/docker or REAL_NODE is missing");
const wanted = new RegExp(process.argv[2] ?? ".");
for (const [name, fn] of Object.entries(all).filter(([n]) => wanted.test(n))) {
  console.log(`\n### ${name}`);
  await fn().catch((e: unknown) => { console.log(`   PROBE FAILED ${String(e)}`); });
}
process.exit(0);
