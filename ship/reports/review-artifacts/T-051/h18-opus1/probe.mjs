// Two questions to the unchanged script, on the table's pretended docker (a copy of the table with other rows).
// 1. What does `status` say of an older version that runs because a person took README's way by hand past a `no`?
// 2. Does the unchanged script refuse the commit `unknown`, and does the unchanged judge?  Usage: node probe.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const at = (path) => fileURLToPath(new URL(path, import.meta.url));
let text = readFileSync(at("../../projects/yaarian/scripts/server-command.test.ts"), "utf8");
text = text.slice(0, text.indexOf('describe("yaarian.sh"'));
text = text.replace('fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))', () => JSON.stringify(at("../../projects/yaarian/infra/server/yaarian.sh")))
  .replace('new URL("../../../data/h6/", import.meta.url)', () => 'new URL("./tmp/", import.meta.url)');
text += `
describe("probe", () => {
  it("an older version that runs by hand past a no", async () => {
    const at = world({ has: "a n", live: "a", started: "a n", runs: "a", db: "n" });
    console.log((await at.run("status")).out);
    const gone = at.get().tags; delete gone["yaarian-backend:a"]; at.set({ tags: gone });
    console.log("--- after docker image rm yaarian-backend:a\\n" + (await at.run("status")).out);
  });
  it("commit unknown", async () => {
    const setup = { ...B, has: "a b z", images: { z: { commit: "unknown" } } };
    console.log((await world(setup).run("deploy z")).out);
    const at = world({ has: "a z", images: { z: { commit: "unknown" } } });
    const docker = join(at.dir, "docker");
    execFileSync(docker, ["tag", "yaarian-backend:z", "yaarian-server:live"]);
    execFileSync(docker, ["compose", "-", "-", "-", "-", "-", "-", "up", "--no-deps", "backend"]);
    console.log("judge: " + at.get().bad.join(", "));
  });
});
`;
mkdirSync(at("tmp"), { recursive: true });
writeFileSync(at("probe.copy.ts"), text);
const r = spawnSync("node", ["--test-reporter=spec", at("probe.copy.ts")], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME } });
console.log(r.stdout, r.stderr.slice(0, 1500));
