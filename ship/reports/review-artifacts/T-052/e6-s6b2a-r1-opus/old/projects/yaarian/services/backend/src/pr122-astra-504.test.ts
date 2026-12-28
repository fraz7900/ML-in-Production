import { expect, it } from "vitest";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("legacy OFF with viewer already off: same status for chat while revoke is parked", async () => {
  const suite = await isolatedDatabase();
  const s = new PairLockScenario(suite);
  try {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!, [f!]);
    const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
    const held = await s.hold(holder, [["SELECT * FROM consents WHERE friendship_id=$1 FOR UPDATE", [id]]]);
    const idle = await s.chat(id, v!, viewer);
    expect(idle.statusCode).toBe(201);
    const revoke = await s.park(friend, () => s.send(friend, "PUT", "/v1/friendships/"+id+"/call-consent", f,
      {friendshipId: id, enabled: false}), holder);
    const release = new Promise<void>((resolve, reject) => {
      setTimeout(() => { held.release().then(resolve, reject); }, 11000);
    });
    const send = s.start(() => s.chat(id, v!, viewer));
    await s.until("viewer finished or blocked", async () => send.done || !!(await s.blockedBackends(viewer,friend)).length);
    console.log(await s.activity());
    const busy = await send.promise;
    await release;
    expect((await revoke.promise).statusCode).toBe(200);
    console.log({idle: idle.statusCode, busy: busy.statusCode, error: busy.json<{error?: string}>().error});
    expect(busy.statusCode).toBe(idle.statusCode);
  } finally { await s.finish(); await suite.close(); }
}, 20000);
