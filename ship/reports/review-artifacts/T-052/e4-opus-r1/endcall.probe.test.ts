// For how long the other person's "end" is refused after a block, a deletion and a replacement of the phone's account.
import { afterAll, beforeAll, expect, it } from "vitest";

import { delay, kit, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit({ poolMax: 8 }); });
afterAll(async () => { await k?.close(); });

it("how long 'end' answers 503", async () => {
  const seen: Record<string, { first: string; refusedFor: number }[]> = { block: [], delete: [] };
  for (let n = 0; n < 8; n++) for (const way of ["block", "delete"] as const) {
    const call = await k.people.friendCall("accepted");
    await delay(n * 137);
    const done = way === "block" ? await k.people.block(call.callee, call.caller) : await k.people.send("DELETE", "/v1/account", call.callee);
    expect(done.statusCode).toBeLessThan(300);
    const began = performance.now();
    let first = "";
    let refusedFor = 0;
    for (;;) {
      const reply = await k.people.action(call.caller, call.id, "end");
      first ||= `${reply.statusCode} ${reply.statusCode === 200 ? "" : reply.body}`;
      if (reply.statusCode === 200 || performance.now() - began > 20_000) break;
      refusedFor = Math.round(performance.now() - began);
      await delay(20);
    }
    seen[way]!.push({ first, refusedFor });
  }
  process.stderr.write(`ENDCALL ${JSON.stringify(seen)}\n`);
  expect(seen.delete!.map((x) => x.first)).toEqual(seen.block!.map((x) => x.first));
});
