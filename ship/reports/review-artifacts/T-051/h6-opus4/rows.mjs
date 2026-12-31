// For each of my four faults one row that the table lacks: holds with the real script, breaks with the fault.
// Usage: node rows.mjs      (after faults.mjs, which writes faults/1 to faults/4)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const TEST = readFileSync(at("../../projects/yaarian/scripts/server-command.test.ts"), "utf8");
const swap = (text, from, to) => { if (!text.includes(from)) throw new Error(`not found: ${from}`); return text.replace(from, () => to); };
mkdirSync(at("tmp"), { recursive: true });
let head = TEST.slice(0, TEST.indexOf('describe("yaarian.sh"'));
head = swap(head, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))', "process.env.SCRIPT!");
head = swap(head, "../../../data/h6/", "tmp/");
writeFileSync(at("rows.copy.ts"), head + `
const rows: Record<string, () => Promise<[boolean, string]>> = {
  "1": async () => { // the first tag call is the mark of what runs
    const at = world({ ...B, started: "", more: { fault: { step: "tag", skip: 0, how: "fail" } } });
    const { code, out } = await at.run("deploy a");
    return [code === 1 && /tag_not_set: started-/.test(out) && !at.get().log.includes("up"), at.now() + " " + out];
  },
  "2": async () => { // nothing ran before; the new one never gets ready and does not stop
    const at = world({ has: "d", more: { stubborn: true } });
    const { code, out } = await at.run("deploy d");
    return [code === 1 && /failed_server_not_stopped/.test(out) && !/left stopped/.test(out), at.now() + " " + out];
  },
  "3": async () => { // Redis refuses, and the name of the running image could not be asked
    const at = world({ ...B, live: "a", more: { health: { redis: "unhealthy" }, fault: { step: "image-inspect", skip: 0, how: "fail" } } });
    const state = at.get();
    const n = (await world({ ...B, live: "a", more: { health: { redis: "unhealthy" } } }).run("status")).calls.indexOf("image-inspect") + 1;
    at.set({ ...state, fault: { n, how: "fail" } });
    const { code, out } = await at.run("status");
    return [code === 1 && /not known/.test(out), "exit " + code + " " + out];
  },
  "4": async () => { // a statement of a cut-off start commits while status waits for the lock
    const at = world({ has: "a y", live: "y", started: "a y", more: { held: "048_new.sql", containers: [container("y", { state: "exited" })] } });
    const { out } = await at.run("status");
    return [/^a: back$/m.test(out), out];
  },
};
const [holds, seen] = await rows[process.env.ROW!]!();
console.log((holds ? "HOLDS  " : "BROKEN ") + seen.trim().replaceAll("\\n", "\\n      "));
`);
const run = (row, script) => new Promise((resolve) => {
  const child = spawn("node", [at("rows.copy.ts")], { stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, SCRIPT: script, ROW: row } });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", () => resolve(out.split("\nℹ")[0]));
});
const rows = ["1", "2", "3", "4"];
const real = await Promise.all(rows.map((row) => run(row, at("../../projects/yaarian/infra/server/yaarian.sh"))));
const faulty = await Promise.all(rows.map((row) => run(row, at(`faults/${row}/yaarian.sh`))));
for (const [i, row] of rows.entries()) console.log(`== row ${row}\n  real:  ${real[i]}\n  fault: ${faulty[i]}`);
