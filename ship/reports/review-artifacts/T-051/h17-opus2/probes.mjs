// The six steps of the README at b7643a0be walked for each state of the wrong image, on the pretended docker of the table,
// and questions about the typed tag and the judge. No container is started. After probes.mjs of round 1. Usage: node probes.mjs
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
const BODY = `
const line = (title: string, r: { code: number | null; out: string }, more = "") =>
  console.log("   " + title + " -> " + r.code + (more ? " [" + more + "]" : "") + ": " + r.out.trim().replaceAll("\\n", " / "));
const docker = (at: ReturnType<typeof world>, ...a: string[]) => execFileSync(join(at.dir, "docker"), a);
// A person takes ONE thing away; when nothing holds the image any more, it goes from the judge's lists too.
const take = (at: ReturnType<typeof world>, what: string, name: string) => {
  const s = at.get();
  if (what === "container") s.containers = s.containers.filter((c: { image: string }) => c.image !== id(name));
  if (what === "mark") delete s.tags["yaarian-server:started-" + name];
  if (what === "live") delete s.tags["yaarian-server:live"];
  const held = s.containers.some((c: { image: string }) => c.image === id(name)) ||
    Object.entries(s.tags).some(([t, i]) => t.startsWith("yaarian-server:") && i === id(name));
  if (!held) for (const list of ["ever", "chosen", "marked"]) s[list] = s[list].filter((i: string) => i !== id(name));
  at.set(s);
};
const stopped = (name: string) => container(name, { state: "exited", id: "stopped-" + name });
// [state, setup, what holds the wrong image, in the order of step 4]
const STATES: [string, Setup, string, string, string[]][] = [
  ["only a mark, a serves", { has: "a b u", live: "a", started: "a u", runs: "a" }, "u", "a", ["mark"]],
  [":live, marked, serving", { has: "a b u", live: "u", started: "a u", runs: "u" }, "u", "a", ["container", "mark", "live"]],
  [":live, marked, in the stopped container", { has: "a b u", live: "u", started: "a u", more: { containers: [stopped("u")] } }, "u", "a", ["container", "mark", "live"]],
  [":live and marked while a serves", { has: "a b u", live: "u", started: "a u", runs: "a" }, "u", "a", ["mark", "live"]],
  ["in a second, stopped container, a serves", { has: "a b u", live: "a", started: "a", more: { containers: [container("a"), stopped("u")] } }, "u", "a", ["container"]],
  ["the same, the stopped one listed first", { has: "a b u", live: "a", started: "a", more: { containers: [stopped("u"), container("a")] } }, "u", "a", ["container"]],
  ["nothing at all, only the target", { has: "a b u", live: "a", started: "a", runs: "a" }, "u", "a", []],
  ["wrong file m, :live while y serves", { has: "a y m", live: "m", started: "y m", runs: "y", db: "y" }, "m", "y", ["mark", "live"]],
  ["wrong file m, in a second, stopped container, y serves", { has: "a y m", live: "y", started: "y m", db: "y", more: { containers: [container("y"), stopped("m")] } }, "m", "y", ["container", "mark"]],
  ["u serves, n only in a second, stopped container", { has: "a y n u", live: "u", started: "u", db: "n", more: { containers: [container("u"), stopped("n")] } }, "u", "y", ["container", "mark", "live"]],
];
for (const [title, setup, wrong, good, held] of STATES) {
  console.log("== S " + title);
  const at = world(setup);
  const serves = at.now().split(" ")[0];
  if (!held.length) line("deploy " + wrong, await at.run("deploy " + wrong), at.now());
  for (const [i, what] of held.entries()) {
    // Stopped before this piece: a copy of the state, so that a start in it does not change the walk.
    line("before the " + what + " goes: deploy " + good, await world(setup, at.get()).run("deploy " + good));
    take(at, what, wrong);
    if (i === held.length - 1) break;
  }
  line("status", await at.run("status"), at.now());
  const last = await at.run("deploy " + good);
  line("step 5: deploy " + good, last, at.now() + (serves === good ? "; stops of the server: " + last.calls.filter((c) => c === "stop").length : ""));
}
console.log("== T two damaged images, u and h, each with a mark; a serves");
{
  const at = world({ has: "a b u h", live: "a", started: "a u h", runs: "a" });
  line("deploy b", await at.run("deploy b"));
  take(at, "mark", "u");
  line("step 5 after u: deploy b", await at.run("deploy b"));
  take(at, "mark", "h");
  line("after the same steps for h: deploy b", await at.run("deploy b"), at.now());
}
console.log("== N the first question about another image fails: is the typed tag said of it?");
{
  const state = stateOf(B);
  state.tags["yaarian-backend:again"] = id("a");
  for (const command of ["deploy again", "back again", "status"]) {
    const { calls } = await world(B, state).run(command);
    for (const n of calls.flatMap((step, i) => (step === "image-inspect" ? [i + 1] : []))) {
      const at = world(B, state);
      at.set({ fault: { n, how: "fail" } });
      line(command + ", call " + n + " fails", await at.run(command));
    }
  }
}
console.log("== J starts put to the judge itself");
for (const [title, setup, x, commit] of [
  ["u itself", { has: "a u", started: "a" }, "u", "x"], ["a beside a marked u", { has: "a u", started: "a u" }, "a", "x"],
  ["a beside a stopped container of h", { has: "a h", started: "a", more: { containers: [stopped("h")] } }, "a", "x"],
  ["control, allowed: b beside a", { has: "a b u", started: "a" }, "b", "x"],
  ["an image without a commit", { has: "a b", started: "a" }, "b", ""],
] as [string, Setup, string, string][]) {
  const state = stateOf(setup);
  if (!commit) (state.images[id(x)] as { commit: string }).commit = "";
  const at = world(setup, state);
  at.set({ locked: true, command: "back", from: 0, containers: [] });
  docker(at, "tag", "yaarian-backend:" + x, "yaarian-server:live");
  docker(at, "compose", "-", "-", "-", "-", "-", "-", "up", "--no-deps", "backend");
  console.log("   " + title + ": bad = " + JSON.stringify(at.get().bad));
}
`;
let head = TEST.slice(0, TEST.indexOf('describe("yaarian.sh"'));
head = swap(head, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))',
  JSON.stringify(at("../../projects/yaarian/infra/server/yaarian.sh")));
head = swap(head, "../../../data/h6/", "tmp/");
writeFileSync(at("probes.copy.ts"), head + BODY);
const r = spawnSync("node", [at("probes.copy.ts")], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME } });
console.log((r.stdout + r.stderr).split("\nℹ")[0]);
