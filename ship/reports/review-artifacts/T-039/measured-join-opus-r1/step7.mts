// The joined command with stand-ins: step 7 that throws, step 7 stopped by a signal, and the order of the clean-up.
import { existsSync, readFileSync } from "node:fs";
import { runPhoneCallTest } from "../../projects/yaarian/scripts/phone-call-test.ts";
import { createHarness } from "./harness.mts";

const note = (h: any) => (existsSync(h.notePath) ? readFileSync(h.notePath, "utf8").replace(/\s+/g, " ").slice(0, 400) : "(no note)");
const run = async (name: string, step: (h: any, ctx: any, press: () => void) => Promise<any>, change?: (h: any) => void) => {
  const h: any = createHarness(name, { proof: "b" });
  let press = () => {};
  const signals: string[] = [];
  h.deps.lockName = `join-${name}-${process.pid}`;
  h.deps.onSigint = (handler: () => void) => { press = handler; return () => { signals.push("handlers off"); h.events.push("handlers off"); }; };
  h.deps.measureStep = async (ctx: any) => { h.events.push("step7:start"); try { return await step(h, ctx, press); } finally { h.events.push("step7:end"); } };
  change?.(h);
  let code: unknown;
  try { code = await runPhoneCallTest(h.options, h.deps); } catch (error) { code = `threw ${error}`; }
  const at = h.output.findIndex((l: string) => /^Step 6/.test(l));
  console.log(`\n== ${name}: exit ${code}`);
  console.log("  events after step 7:", h.events.slice(h.events.indexOf("step7:start")).join(", "));
  for (const l of h.output.slice(at)) console.log("  |", l);
  console.log("  note:", note(h));
};

await run("throws", async () => { throw new Error("SECRET recorder fault /home/x"); });
await run("throws-leftover", async () => { throw new Error("fault"); }, (h) => {
  const live = h.deps.execLiveKit;
  h.deps.execLiveKit = async (cmd: string, s: any) => (cmd === "stop" ? { ok: false, stdout: "", stderr: "", code: 1 } : live(cmd, s));
});
await run("signal", async (h, ctx, press) => {
  const over = new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve()));
  setTimeout(press, 20);
  await over;
  h.events.push(`asks database while the backend is up: ${!h.events.includes("backend:stop")}`);
  await new Promise((r) => setTimeout(r, 30));
  press(); // a second Ctrl-C while the record is being closed
  await new Promise((r) => setTimeout(r, 30));
  return "not_measured";
});
