// A ring that runs out between the decision and the server's next look at the calls; the order in which a practice partner with
// an open friend request hears of both; and what the server's log says of it all.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { suspend } from "@src/staff/decide.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

describe("the last things", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 6 }); });
  afterAll(async () => { await k?.close(); });

  it("a ring in its last half second looks the same to the one who is called", async () => {
    const one = async (way: "block" | "suspend") => {
      const { id, caller: gone, callee: viewer } = await k.people.friendCall("ringing");
      const ear = await k.listen(viewer, gone);
      await delay(200);
      ear.told.length = 0;
      await k.sql("UPDATE calls SET created_at = clock_timestamp() - interval '59500 ms', ring_expires_at = clock_timestamp() + interval '500 ms' WHERE id = $1", [id]);
      const began = Date.now();
      await (way === "block" ? k.people.block(gone, viewer) : suspend(k.services, "s1", gone.accountId, RULES));
      await delay(5_000);
      ear.socket.terminate();
      return [...ear.told, ...k.pushedTo(viewer, gone, began)].sort((a, b) => a.at - b.at).map((x) => x.what);
    };
    const got = await Promise.all([one("block"), one("suspend"), one("suspend"), one("suspend")]);
    process.stderr.write(`RING ${JSON.stringify(got, null, 1)}\n`);
    for (const suspended of got.slice(1)) expect.soft(suspended).toEqual(got[0]);
  });

  it("the request and the call end together for a practice partner who has also asked to be friends", async () => {
    const one = async (way: "block" | "suspend") => {
      const { caller: gone, callee: viewer } = await k.people.practiceCall();
      await k.grown([gone, viewer]);
      await k.people.askFriend(viewer, gone);
      const ear = await k.listen(viewer, gone);
      await delay(200);
      ear.told.length = 0;
      const began = Date.now();
      await (way === "block" ? k.people.block(gone, viewer) : suspend(k.services, "s1", gone.accountId, RULES));
      await delay(4_500);
      ear.socket.terminate();
      return ear.told.map((x) => `${x.at - began} ms ${JSON.parse(x.what).type}`);
    };
    process.stderr.write(`TOGETHER ${JSON.stringify(await Promise.all([one("block"), one("suspend"), one("suspend")]), null, 1)}\n`);
  });

  it("no line of the log tells of the suspension", async () => {
    const all = k.logs.join("\n");
    process.stderr.write(`LOGS ${k.logs.length} ${JSON.stringify([...new Set(k.logs.map((x) => x.replace(/"(time|ms|duration\w*)":[\d."TZ:-]+/g, "")))].slice(0, 25), null, 1)}\n`);
    expect(all).not.toMatch(/suspend|banned|staff|acct_|freq_|treq_|requests_ended/i);
  });
});
