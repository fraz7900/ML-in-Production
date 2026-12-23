// A terminal sends Ctrl-C to the whole foreground process group. Here: own group, SIGINT to that group.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const here = import.meta.dirname;
const tsx = join(here, "../../projects/yaarian/node_modules/.bin/tsx");

async function waitFor(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) { if (check()) return; await delay(50); }
  throw new Error(`never reached: ${what}`);
}

async function scenario(name: string, env: Record<string, string>, drive: (dir: string, out: () => string, ctrlC: () => void) => Promise<void>): Promise<void> {
  const dir = join(here, "work", `${name}-${process.pid}`);
  mkdirSync(join(dir, "state"), { recursive: true });
  const child = spawn(tsx, [join(here, "group-driver.mts"), dir], {
    detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env, FAKE_ADB_STATE: join(dir, "state") },
  });
  let text = "";
  child.stdout.on("data", (c: Buffer) => { text += c.toString(); });
  child.stderr.on("data", (c: Buffer) => { text += c.toString(); });
  const closed = new Promise((r) => child.once("close", r));
  await drive(dir, () => text, () => { process.kill(-child.pid!, "SIGINT"); });
  await closed;
  console.log(`\n### ${name}\n${text}`);
  console.log(`   mappings left on the stand-in phone: ${JSON.stringify(readdirSync(join(dir, "state")))}`);
  const note = join(dir, "phone-call-test.json");
  console.log(`   note: ${existsSync(note) ? readFileSync(note, "utf8").replace(/\s+/g, " ") : "none"}`);
}

await scenario("G1-ctrlC-while-mapping", { FAKE_ADB_ADD_SLEEP: "3" }, async (dir, _out, ctrlC) => {
  await waitFor(() => existsSync(join(dir, "busy-add")), "add 8081");
  await delay(100);
  ctrlC();
});
await scenario("G2-second-ctrlC-during-cleanup", { FAKE_ADB_REMOVE_SLEEP: "1" }, async (dir, out, ctrlC) => {
  await waitFor(() => out().includes("Step 7"), "step 7");
  ctrlC();
  await waitFor(() => existsSync(join(dir, "busy-remove")), "first remove");
  await delay(200);
  ctrlC();
});
await scenario("G3-one-ctrlC-control", { FAKE_ADB_REMOVE_SLEEP: "0" }, async (_dir, out, ctrlC) => {
  await waitFor(() => out().includes("Step 7"), "step 7");
  ctrlC();
});
