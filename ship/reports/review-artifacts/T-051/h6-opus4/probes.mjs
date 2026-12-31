// Reproductions of 1275 to 1308 and questions of my own, with the table's helpers and its pretended Docker.
// Usage: node probes.mjs old | head | <path of a script>      Prints HOLDS / BROKEN for each, and what was seen.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const OLD = "edfa284ee81c1e3ef320e1b35a9827d2d6d27c14";
const NAME = "projects/yaarian/infra/server/yaarian.sh";
mkdirSync(at("tmp"), { recursive: true });
mkdirSync(at("old"), { recursive: true });
const which = process.argv[2] ?? "head";
let script = at(`../../${NAME}`);
if (which === "old") {
  script = at("old/yaarian.sh");
  writeFileSync(script, spawnSync("git", ["show", `${OLD}:${NAME}`], { cwd: at("."), encoding: "utf8" }).stdout);
} else if (which !== "head") script = which;

const TEST = readFileSync(at("../../projects/yaarian/scripts/server-command.test.ts"), "utf8");
const swap = (text, from, to) => { if (!text.includes(from)) throw new Error(`not found: ${from}`); return text.replace(from, () => to); };
let head = TEST.slice(0, TEST.indexOf('describe("yaarian.sh"'));
head = swap(head, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))', "process.env.SCRIPT!");
head = swap(head, "../../../data/h6/", "tmp/");
writeFileSync(at("probes.copy.ts"), head + `
const say = (name: string, holds: boolean, text: string) => console.log((holds ? "HOLDS  " : "BROKEN ") + name + "\\n    " + text.trim().replaceAll("\\n", "\\n    "));
const nth = (calls: string[], step: string, n: number) => { let i = -1; while (n--) i = calls.indexOf(step, i + 1); return i + 1; };
// A run without the table's own assertions on \`bad\`: it is returned instead.
const raw = async (w: ReturnType<typeof world>, args: string) => {
  w.set({ command: args.split(" ")[0], from: w.get().log.length, bad: [] });
  const r = await w.start(args).done;
  return { ...r, bad: w.get().bad as string[] };
};
const NEVER = { state: "created", health: "none", since: "0001-01-01T00:00:00Z" };

const cases: (() => Promise<void>)[] = [
  async () => {
    const setup = { ...B, more: { health: { postgres: "unhealthy" } } };
    const n = nth((await world(setup).run("status")).calls, "inspect", 2);
    const { code, out } = await raw(world({ ...setup, more: { ...setup.more, fault: { n, how: "fail" } } }), "status");
    say("1300/1277 Postgres unhealthy, Redis not asked: exit 1", code === 1 && /redis: not known/.test(out), "exit " + code + "\\n" + out);
  },
  async () => { // every image-inspect call of status and back fails in turn, also with a precondition refused
    const seen: string[] = [];
    for (const [setup, command] of [[with48("n"), "status"], [with48("n"), "back a"], [Y, "deploy a"],
      [{ ...with48("n"), more: { health: { redis: "unhealthy" } } }, "status"]] as [Setup, string][]) {
      const { calls } = await world(setup).run(command);
      for (const n of calls.flatMap((c, i) => (c === "image-inspect" ? [i + 1] : []))) {
        const { code, out } = await raw(world({ ...setup, more: { ...setup.more, fault: { n, how: "fail" } } }), command);
        if (code !== 1 || /\\(commit \\)/.test(out)) seen.push(command + " call " + n + ": exit " + code + "\\n" + out);
      }
    }
    say("1301 no blank name, exit 1, at every failed look-up", seen.length === 0, seen.length + " wrong\\n" + seen.slice(0, 2).join("\\n"));
  },
  async () => {
    const { code, out } = await raw(world({ ...B, live: "a", more: { configured: "yaarian-backend:b" } }), "status");
    say("1302 settings name another image: no word about server up -d", !/would start/.test(out), "exit " + code + "\\n" + out);
  },
  async () => {
    const { code, out } = await raw(world({ ...B, more: { health: { redis: "" } } }), "status");
    say("1303 empty health answer is not known", code === 1 && /redis: not known/.test(out), "exit " + code + "\\n" + out);
  },
  async () => { // 1305, plain and with a cut at rm; status before
    const setup: Setup = { has: "a y", live: "a", started: "a", db: "y", more: { containers: [container("y", NEVER)] } };
    const before = await raw(world(setup), "status");
    const w = world(setup);
    const r = await raw(w, "back a");
    say("1305 only a never-started container says yes: refused, as status says", r.bad.length === 0 && r.code === 1 && /a: refused/.test(before.out),
      "bad " + JSON.stringify(r.bad) + ", exit " + r.code + "\\n" + before.out + r.out);
  },
  async () => { // 1305, the never-started one beside the real one
    const setup: Setup = { has: "a b y", live: "b", started: "a b", db: "y", more: { containers: [container("b"), container("y", { ...NEVER, id: "second" })] } };
    const before = await raw(world(setup), "status");
    const r = await raw(world(setup), "back a");
    say("1305 beside a running server", r.bad.length === 0 && r.code === 1 && /a: refused: migration_unknown/.test(before.out), "exit " + r.code + "\\n" + before.out + r.out);
  },
  async () => { // 1306: 049 commits between the refusal and the stop
    const w = world({ ...with48("e", "a e"), more: { db: Object.keys(IMAGES.y!.migrations), held: "049_fails.sql" } });
    const one = await raw(w, "back a");
    w.set({ containers: [container("e", { state: "exited" })] });
    const state = await raw(world({ has: "a e" }, w.get()), "status");
    const two = await raw(w, "back a");
    say("1306 after the stop both files are named, by status too", /048_new.*049_fails/.test(two.out) && /a: refused.*048_new.*049_fails/.test(state.out), one.out + state.out + two.out);
  },
  async () => { // 1308: time between the first question of the wait and the stop
    const n = nth((await world(B).run("deploy a")).calls, "up", 1) + 1;
    const w = world({ ...B, more: { fault: { n, how: "hang" } } });
    const began: number[] = [];
    const since = Date.now();
    const run = raw(w, "deploy a");
    let last = 0, ended = false;
    void run.then(() => (ended = true));
    while (!ended) {
      const log = (() => { try { return w.get().log as string[]; } catch { return []; } })();
      for (; last < log.length; last++) began[last] = Date.now() - since;
      await sleep(10);
    }
    const { out } = await run;
    const log = w.get().log as string[];
    const took = began[n]! - began[n - 1]!;
    say("1308 the wait ends with its time", log[n] === "stop" && took < READY_SECONDS * 1000 + 700, took + " ms for a wait of " + READY_SECONDS + " s, next call " + log[n] + "\\n" + out);
  },
  async () => {
    const { out } = await raw(world({ ...B, live: "a", more: { containers: [container("b", { state: "paused" })] } }), "status");
    say("1275 paused", /server: paused/.test(out) && !/would start/.test(out), out);
  },
  async () => {
    const calls = (await world(B).run("deploy a")).calls;
    const { out } = await raw(world({ ...B, more: { fault: { n: nth(calls, "stop", 1) + 1, how: "fail" } } }), "deploy a");
    say("1278 the look after the stop fails", !/not_stopped/.test(out), out);
  },
  async () => {
    const r = await raw(world({ ...B, images: { b: { answers: "hangs" } } }), "deploy a");
    say("1279 /readyz hangs", r.code === 0, "exit " + r.code + "\\n" + r.out);
  },
  async () => {
    const state = stateOf(B);
    state.tags["yaarian-backend:again"] = id("a");
    const r = await raw(world(B, state), "deploy again");
    const y = await raw(world(Y), "deploy a");
    say("1281/1282 typed tag, only back starts it", /ready: again/.test(r.out) && /only \`back a\` starts it/.test(y.out), r.out + y.out);
  },
  // My own questions.
  async () => { // is a refusal that hides the list named in the README?
    const setup = with48("n");
    const state = stateOf(setup);
    state.images[id("a")]!.commit = "unknown";
    state.containers = [container("n", { state: "exited" })];
    const r = await raw(world(setup, state), "back a");
    say("Q1 stopped, back to an image without a commit: every file is named", /048_new/.test(r.out), "exit " + r.code + "\\n" + r.out);
  },
  async () => { // no_back hides mixed
    const setup: Setup = { has: "a n w", live: "n", started: "a n", db: "n", more: { containers: [container("n", { state: "exited" })] } };
    const r = await raw(world(setup), "back w");
    say("Q2 stopped, 048 is no and w has 049 of its own: both reasons are named", /048_new/.test(r.out) && /049_other/.test(r.out), "exit " + r.code + "\\n" + r.out);
  },
  async () => { // migration_changed, the other image is :live and in the stopped container: remove its mark, again
    const setup: Setup = { has: "a y m", live: "y", started: "a y", db: "y", more: { containers: [container("y", { state: "exited" })] } };
    const w = world(setup);
    const one = await raw(w, "deploy m");
    const { ["yaarian-server:started-y"]: _gone, ...tags } = w.get().tags;
    w.set({ tags });
    const two = await raw(w, "deploy m");
    say("Q3 migration_changed ends once the other image's mark is removed", !/migration_changed/.test(two.out), one.out + two.out);
  },
  async () => { // a damaged image that :live and a container hold: the README sends to the way by hand
    const setup: Setup = { has: "a u", live: "u", started: "a u", db: "a", more: { containers: [container("u", { state: "exited" })] } };
    const w = world(setup);
    const { ["yaarian-server:started-u"]: _gone, ...tags } = w.get().tags;
    w.set({ tags });
    const r = await raw(w, "deploy a");
    say("Q4 damaged image held by :live: step 2 says something other than image_not_read", !/image_not_read/.test(r.out), "exit " + r.code + "\\n" + r.out);
  },
  async () => { // the stop fails late, the look says stopped
    const calls = (await world(B).run("deploy a")).calls;
    const w = world({ ...B, more: { fault: { n: nth(calls, "stop", 1), how: "late" } } });
    const r = await raw(w, "deploy a");
    w.set({ fault: undefined });
    const again = await raw(w, "deploy a");
    say("Q5 stop ended with an error, the look sees it stopped", again.code === 0, r.out + again.out);
  },
  async () => { // failed deploy, and the failed one does not stop
    const setup: Setup = { has: "a d", live: "a", started: "a", runs: "a" };
    const calls = (await world(setup).run("deploy d")).calls;
    const w = world({ ...setup, more: { fault: { n: nth(calls, "stop", 2), how: "fail" } } });
    const r = await raw(w, "deploy d");
    say("Q6 the failed one does not stop: nothing more starts, and it is said", r.bad.length === 0 && /failed_server_not_stopped/.test(r.out) && r.code === 1, w.now() + "\\n" + r.out);
  },
  async () => { // failed deploy, the way back fails too, its stop is not seen
    const setup: Setup = { ...B, has: "b d", more: {} };
    const w = world({ ...setup, images: { b: { broken: true } } });
    const r = await raw(w, "deploy d");
    say("Q7 both fail: left stopped, said so", r.code === 1 && /did not become ready either/.test(r.out) && w.now().startsWith("- "), w.now() + "\\n" + r.out);
  },
  async () => { // the chosen one restarts all the time
    const r = await raw(world({ ...B, more: { containers: [container("b", { state: "restarting", restarts: 9 })] } }), "status");
    say("Q8 restarting chosen one: no word about server up -d", !/would start/.test(r.out), r.out);
  },
  async () => { // the way by hand as a whole, to a past n; then the person stops after 4, and after the tag of 5
    const setup = with48("n");
    const w = world(setup);
    w.set({ containers: [container("n", { state: "exited" })] });
    const after1 = await raw(w, "status");
    const two = await raw(w, "back a");
    const after4 = await raw(w, "status"); // a has its mark already
    w.set({ tags: { ...w.get().tags, "yaarian-server:live": id("a") } });
    const after5a = await raw(w, "status");
    const forward = await raw(world(setup, w.get()), "deploy n");
    w.set({ containers: [container("a")] });
    const after5b = await raw(w, "status");
    const n = await raw(w, "deploy n");
    say("Q9 the way by hand, stopped after each step", forward.code === 0 && n.code === 0 && n.bad.length === 0,
      ["after 1:", after1.out, "2:", two.out, "after 4:", after4.out, "after the tag of 5:", after5a.out, "deploy n from there:", forward.out, "after 5:", after5b.out, "deploy n:", n.out].join("\\n"));
  },
  async () => { // Q3 the other way round: m was started by hand, y has the applied file and is wanted back
    const w = world({ has: "a y m", live: "m", started: "a y m", db: "y", more: { containers: [container("m", { state: "exited" })] } });
    const one = await raw(w, "back y");
    const { ["yaarian-server:started-m"]: _gone, ...tags } = w.get().tags;
    w.set({ tags });
    const two = await raw(w, "back y");
    say("Q3b the wrong image is :live and in the stopped container, its mark is removed", !/migration_changed/.test(two.out), one.out + two.out);
  },
];
for (const one of process.env.LAST ? cases.slice(-1) : cases) await one().catch((error: Error) => console.log("ERROR " + error.message.slice(0, 800)));
`);
const r = spawnSync("node", [at("probes.copy.ts")], { encoding: "utf8", maxBuffer: 1e8, env: { PATH: process.env.PATH, HOME: process.env.HOME, SCRIPT: script,
  ...(process.argv[3] === "last" ? { LAST: "1" } : {}) } });
console.log(`script: ${script}\n${r.stdout}${r.stderr.slice(-2500)}\nexit ${r.status}`);
