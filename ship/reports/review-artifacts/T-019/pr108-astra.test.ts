import { expect, it } from "vitest";
import { waitForPhase, JoinCheckError } from "./rooms/join-phases.js";
import { change } from "./delivery.js";
import type { Pool } from "pg";

for (const phase of ["intake", "gate", "commit"]) {
  for (const offset of [-1, 0, 1]) {
    it(phase + " offset " + offset, async () => {
      let now = 0;
      const clock = { now: () => now, schedule: () => () => {} };
      const outcome = waitForPhase(5000, async p => {
        if (phase === "commit") p.gate();
        now = (phase === "commit" ? 2000 : 5000) + offset;
        if (phase === "gate") p.gate();
        p.observeCommit();
        return "ok";
      }, clock);
      if (offset < 0) await expect(outcome).resolves.toBe("ok");
      else await expect(outcome).rejects.toBeInstanceOf(JoinCheckError);
    });
  }
}
it("silent COMMIT, then late dispatch exactly once", async () => {
  let now = 0, calls = 0, delay = 0;
  let fire!: () => void;
  const clock = { now: () => now, schedule: (ms: number, wake: () => void) => {
    delay = ms; fire = wake; return () => {};
  }};
  let resume!: () => void;
  const commit = new Promise<void>(resolve => { resume = resolve; });
  const pool = {connect: async () => ({release() {}, query: async (sql: string) => {
    if (sql === "COMMIT") await commit;
  }})} as unknown as Pool;
  const run = waitForPhase(5000, p => change(pool, async (_db, deliver) => {
    deliver.required(async () => { calls++; await new Promise(() => {}); });
    return "ok";
  }, {beforeCommit:p.gate, afterCommit:p.observeCommit, detach: action => { void action(); }}), clock);
  await new Promise(resolve => setImmediate(resolve));
  expect(delay).toBe(2000);
  now = 1999; fire(); expect(delay).toBe(1);
  now = 2000; fire();
  await expect(run).rejects.toBeInstanceOf(JoinCheckError);
  expect(calls).toBe(0);
  resume();
  await new Promise(resolve => setImmediate(resolve));
  expect(calls).toBe(1);
});
