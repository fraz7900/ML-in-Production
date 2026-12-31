// Questions of my own to the script of this head, against the pretended docker of its table. No container is started.
// Usage: node probes.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not there once: ${from}`);
  return text.replace(from, () => to);
};
const TEST = readFileSync(at("../../projects/yaarian/scripts/server-command.test.ts"), "utf8");
mkdirSync(at("tmp"), { recursive: true });
const build = (file, judge) => {
  let head = TEST.slice(0, TEST.indexOf('describe("yaarian.sh"'));
  head = swap(head, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))',
    JSON.stringify(at("../../projects/yaarian/infra/server/yaarian.sh")));
  head = swap(head, "../../../data/h6/", "tmp/");
  writeFileSync(at(file), judge(head) + BODY);
};
const BODY = `
const show = (title: string, r: { code: number | null; out: string }, more = "") =>
  console.log("== " + title + " -> " + r.code + (more ? "  [" + more + "]" : "") + "\\n   " + r.out.trim().replaceAll("\\n", "\\n   "));
const twoTags = (setup: Setup, tag: string, image: string) => {
  const state = stateOf(setup);
  state.tags["yaarian-backend:" + tag] = id(image);
  return state;
};
const calls: Record<string, () => Promise<void>> = {
  async names() {
    const T: Setup = { ...B, has: "a b u" };
    for (const command of ["deploy again", "back again", "deploy u", "status"])
      show("N1 the target u cannot be read, tags u and again: " + command, await world(T, twoTags(T, "again", "u")).run(command));
    const C: Setup = { ...B, has: "a b u", started: "a b u" };
    for (const command of ["deploy again", "back again", "deploy a", "status"])
      show("N2 the target a (tags a, again) is good, the marked u is not: " + command, await world(C, twoTags(C, "again", "a")).run(command));
    for (const command of ["deploy again", "deploy u"])
      show("N3 u is the target and counts too, tags u and again: " + command, await world(C, twoTags(C, "again", "u")).run(command));
    const bare = stateOf({ ...B, has: "a b", started: "a b u" });
    show("N4 the marked u has no backend tag: deploy a", await world(B, bare).run("deploy a"));
    // The way back names what served, not what was typed: y is started here, and turns unreadable is not pretended.
    const W: Setup = { has: "a e", live: "a", started: "a", runs: "a" };
    show("N5 the way back, target with two tags: deploy again", await world(W, twoTags(W, "again", "e")).run("deploy again"));
  },
  async onlyMarked() {
    // b serves and is :live; u carries only a mark. Is taking the server down needed?
    const at = world({ ...B, has: "a b u", started: "a b u" });
    show("M1 u only marked, b serves: deploy a", await at.run("deploy a"), at.now());
    const { tags } = at.get();
    delete tags["yaarian-server:started-u"];
    at.set({ tags, ever: [id("a"), id("b")] });
    show("M2 its mark removed, b was never stopped: status", await at.run("status"), at.now());
    show("M3 deploy a", await at.run("deploy a"), at.now());
    const never = world({ ...B, has: "a b u" });
    show("M4 u was never started, b serves: deploy u", await never.run("deploy u"), never.now());
    show("M5 and everything else is free: status", await never.run("status"), never.now());
    show("M6 deploy a", await never.run("deploy a"), never.now());
  },
  async noCommit() {
    // u (damaged) serves. The chosen one has every migration, as the README's step 1 asks, but says no commit.
    const setup: Setup = { has: "a u", live: "u", started: "a u", runs: "u" };
    const state = stateOf(setup);
    state.images[id("a")]!.commit = "";
    const at = world(setup, state);
    show("C1 before anything is stopped: status", await at.run("status"), at.now());
    const { tags } = at.get();
    delete tags["yaarian-server:started-u"]; delete tags["yaarian-server:live"];
    at.set({ tags, containers: [], ever: [id("a")], chosen: [], marked: [] });
    show("C2 after step 3: deploy a", await at.run("deploy a"), at.now());
  },
  async partly() {
    // Which of mark, :live and container is enough to refuse? Every subset, for a damaged and for a wrong image.
    for (const [bad, good, db] of [["u", "a", "a"], ["m", "y", "y"]] as const)
      for (const mask of [1, 2, 3, 4, 5, 6, 7, 0]) {
        const setup: Setup = { has: "a y " + bad, db, started: good + (mask & 1 ? " " + bad : ""), ...(mask & 2 ? { live: bad } : {}),
          more: { containers: mask & 4 ? [container(bad, { state: "exited" })] : [] } };
        const at = world(setup);
        const r = await at.run("deploy " + good);
        show("S " + bad + " held by" + (mask & 1 ? " mark" : "") + (mask & 2 ? " :live" : "") + (mask & 4 ? " container" : "") + (mask ? "" : " nothing"), r, at.now());
      }
  },
  async handLive() {
    // The way the first brief proposed, not in the README: :live set by hand to a version that never ran.
    const at = world({ has: "a y n", started: "a n", live: "y", db: "n" });
    show("L1 n (says no) and y (says yes, set by hand) count: back a", await at.run("back a"), at.now());
    const removed = world({ has: "a y n", started: "a", live: "y", db: "n" });
    show("L2 the mark of n removed too: back a", await removed.run("back a"), removed.now());
  },
  async judge() {
    // Forbidden starts put to the judge itself. bad has to name each of them.
    const docker = (at: ReturnType<typeof world>, ...a: string[]) => execFileSync(join(at.dir, "docker"), a);
    const up = (at: ReturnType<typeof world>) => docker(at, "compose", "-", "-", "-", "-", "-", "-", "up", "--no-deps", "backend");
    for (const [title, setup, x] of [
      ["m beside a marked y", { has: "a y m", started: "a y", db: "y" }, "m"],
      ["a, past the no of n", { has: "a n", started: "a n", db: "n" }, "a"],
      ["a, past a file nobody has", { has: "a", started: "a", db: "y" }, "a"],
      ["w, mixed", { has: "a y w", started: "a y", db: "y" }, "w"],
      ["the second new row, m not taken away: y beside m", { has: "a y m", live: "m", started: "y m", db: "y" }, "y"],
      ["the second new row, m taken away, then m started", { has: "a y m", started: "y", db: "y" }, "m"],
      ["control, allowed: y beside y", { has: "a y", started: "a y", db: "y" }, "y"],
    ] as [string, Setup, string][]) {
      const at = world(setup);
      at.set({ locked: true, command: "back", from: 0 });
      docker(at, "tag", "yaarian-backend:" + x, "yaarian-server:live");
      up(at);
      console.log("== J " + title + ": bad = " + JSON.stringify(at.get().bad));
    }
  },
  async markedOnly() {
    // The state of 1385: a mark set by the script's own tag call, cut before :live moved.
    const at = world({ ...B, has: "a b y m", more: { fault: { step: "tag", skip: 2, how: "cut" } } });
    await at.run("deploy y");
    at.set({ fault: undefined });
    show("K1 the script itself after the cut: deploy m", await at.run("deploy m"), at.now());
    execFileSync(join(at.dir, "docker"), ["tag", "yaarian-backend:m", "yaarian-server:live"]);
    execFileSync(join(at.dir, "docker"), ["compose", "-", "-", "-", "-", "-", "-", "up", "--no-deps", "backend"]);
    console.log("== K2 a start of m put to the judge: bad = " + JSON.stringify(at.get().bad));
  },
};
for (const name of process.env.ONLY ? [process.env.ONLY] : Object.keys(calls)) { console.log("######## " + name); await calls[name]!(); }
`;
build("probes.copy.ts", (head) => head);
// The judge as it is on main: without the list of marks.
build("probes.main-judge.copy.ts", (head) => swap(head, "[...new Set([...s.ever, ...s.chosen, ...s.marked])]", "[...new Set([...s.ever, ...s.chosen])]"));
const run = (file, only = "") => {
  const r = spawnSync("node", [at(file)], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, ONLY: only } });
  console.log((r.stdout + r.stderr).split("\nℹ")[0]);
};
run("probes.copy.ts");
console.log("######## the judge of main");
run("probes.main-judge.copy.ts", "markedOnly");
