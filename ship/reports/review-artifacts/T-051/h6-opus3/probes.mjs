// Direct probes with the table's own helpers and pretended Docker. Each says what it saw; HOLDS / BROKEN is my reading.
// Usage: node probes.mjs      (makes probes.copy.ts from the table's first part and runs it)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const TEST = readFileSync(at("../../projects/yaarian/scripts/server-command.test.ts"), "utf8");
const swap = (text, from, to) => { if (!text.includes(from)) throw new Error(`not found: ${from}`); return text.replace(from, () => to); };
mkdirSync(at("tmp"), { recursive: true });
let head = TEST.slice(0, TEST.indexOf('describe("yaarian.sh"'));
head = swap(head, '"../infra/server/yaarian.sh"', '"../../projects/yaarian/infra/server/yaarian.sh"');
head = swap(head, "../../../data/h6/", "tmp/");
head = swap(head, '  out(last.includes("to_regclass") ? "t" : ', '  out(last.includes("to_regclass") ? (s.fresh && !s.db.length ? "f" : "t") : ');
writeFileSync(at("probes.copy.ts"), head + `
const say = (name: string, holds: boolean, text: string) => console.log((holds ? "HOLDS  " : "BROKEN ") + name + "\\n    " + text.trim().replaceAll("\\n", "\\n    "));
const nth = (calls: string[], step: string, n: number) => { let i = -1; while (n--) i = calls.indexOf(step, i + 1); return i + 1; };

const cases: (() => Promise<void>)[] = [
  async () => { // what could not be asked is \`not known\` with exit 1, also beside a refusal
    const setup = { ...B, more: { health: { postgres: "unhealthy" } } };
    const calls = (await world(setup).run("status")).calls;
    const at = world(setup);
    at.set({ fault: { n: nth(calls, "inspect", 2), how: "fail" } });
    const { code, out } = await at.run("status");
    say("P1 Postgres not healthy and Redis not asked: exit 1", code === 1, "exit " + code + "\\n" + out);
  },
  async () => { // the stop worked, the look after it fails
    const calls = (await world(B).run("deploy a")).calls;
    const at = world(B);
    at.set({ fault: { n: calls.indexOf("stop") + 2, how: "fail" } });
    const { code, out } = await at.run("deploy a");
    const runs = at.now().split(" ")[0];
    say("P2 the server is stopped, the next question fails: no word that it did not stop", !(runs === "-" && /not_stopped/.test(out)), "exit " + code + ", runs: " + runs + "\\n" + out);
  },
  async () => { // a server whose /readyz hangs while Docker still says healthy
    const at = world({ ...B, more: { fault: { step: "readyz", how: "hang" } } });
    writeFileSync(join(at.dir, "limit"), "2");
    const { code, out } = await at.run("deploy a");
    say("P3 /readyz of the running server hangs: the word is not Docker's", !/docker_does_not_answer/.test(out), "exit " + code + ", " + at.now() + "\\n" + out);
  },
  async () => { // a database without schema_migrations
    const at = world({ has: "a", more: { db: [], fresh: true } });
    const { code, out } = await at.run("deploy a");
    say("P4 the first start on an empty database", code === 0 && at.now() === "a a a", "exit " + code + ", " + at.now() + "\\n" + out);
  },
  async () => { // the README's way by hand twice, one after the other: the image between them had a migration of its own
    const at = world({ has: "a w m", live: "a", started: "a", runs: "a" });
    const s = at.get();
    // by hand to y (048, applied), then by hand to a: \`server up -d\` replaces the container, no mark is set for y
    s.db.push("048_new.sql");
    at.set({ db: s.db, containers: [container("a")], tags: { ...s.tags, "yaarian-server:live": id("a") } });
    const status = await at.run("status");
    const { code, out } = await at.run("deploy m"); // m: 048 with other bytes than those applied
    say("P5 by hand to y, by hand back to a, then deploy m, whose 048 differs from the applied one: refused", code !== 0, "exit " + code + ", " + at.now() + "\\n" + status.out + out);
  },
  async () => { // a paused server
    const at = world({ ...B, more: { containers: [container("b", { state: "paused" })] } });
    const { code, out } = await at.run("status");
    say("P6 a paused server is not called \`not running\`, nor startable by \`server up -d\`", !/not running/.test(out), "exit " + code + "\\n" + out);
  },
  async () => { // two started images that disagree on the line, the \`yes\` first and the \`no\` first
    for (const started of ["a y n", "a n y"]) {
      const at = world({ has: "a y n", live: "y", started, runs: "y", db: "y" });
      const { code, out } = await at.run("back a");
      say("P8 one image says yes and another no, order " + started, code === 1 && /migration_no_back/.test(out), "exit " + code + "\\n" + out);
    }
  },
  async () => { // two tags for one image
    const at = world(B);
    at.set({ tags: { ...at.get().tags, "yaarian-backend:again": id("a") } });
    const { code, out } = await at.run("deploy again");
    say("P7 the tag that was typed is the tag that is said", /again/.test(out), "exit " + code + "\\n" + out);
  },
];
await Promise.all(cases.map((one) => one().catch((error: Error) => console.log("ERROR " + error.message.slice(0, 600)))));
`);
const r = spawnSync("node", [at("probes.copy.ts")], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME } });
console.log(r.stdout, r.stderr.slice(-1500), "exit", r.status);
