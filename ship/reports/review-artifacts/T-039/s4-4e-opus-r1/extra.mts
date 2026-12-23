// S4.4b review r1x: two more cases. The container is never removed, so every run on this computer has the SAME container id.
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { folder, left, lines, reap, stopAndShow, tool, until, up, upId, world } from "./lib.mjs";

const w = world("x1"); const a = folder(w, "A"); const b = folder(w, "B");
const ra = tool(w, a, "run", { FAKE_METRO_PORT: "28211" }); await until(() => ra.out().includes("Step 7"));
console.log(`run in A: LiveKit ${upId(w)}`); process.kill(ra.child.pid!, "SIGKILL"); await ra.exited; reap(a);
if (existsSync(join(w.docker, "up"))) unlinkSync(join(w.docker, "up"));
const rb = tool(w, b, "run", { FAKE_METRO_PORT: "28212" }); await until(() => rb.out().includes("Step 7"));
console.log(`A crashed, its LiveKit ended; run in B: LiveKit ${upId(w)} (the same container)`);
await stopAndShow(w, a); console.log(`   LiveKit of B still up: ${up(w)}`);
process.kill(-rb.child.pid!, "SIGINT"); await rb.exited; console.log(`B ends:\n${lines(rb.out().split("\n").filter((l) => /Step 8|exit/.test(l)).join("\n"))}\n   ${left(w, b)}`);
process.exit(0);
