"""Run in the review worktree after prepare.py. Preserve all original U5 assertions."""
from pathlib import Path
safety = Path(__file__).resolve().parent / "projects/yaarian/services/backend/src/safety"
test = (safety / "unfriend-privacy.test.ts").read_text()
before = "    const seen = [await listening(blocked.y), await listening(removed.y)];"
after = "    expect((await w.remove(removed.x, removed.id)).statusCode).toBe(204);"
assert before in test and after in test
test = test.replace(before, before+"""
    const reply = await w.app.inject({method:"GET", url:`/v3/friendships/${removed.id}/call-consent`,
      headers: {"consent-writer": randomUUID(), authorization: `Bearer ${removed.y.sessionToken}`}});
    expect(reply.statusCode).toBe(200);
    const {offer} = reply.json();
    expect(offer.friendshipId).toBe(removed.id);
    const extra = await w.app.injectWS("/v1/events", {headers:{
      "sec-websocket-protocol": `yaarian.v3, ${removed.y.sessionToken}`}});
    const received = [];
    extra.on("message", data => received.push(JSON.parse(data.toString()).type));
""").replace(after, after+"""
    // Fault: echo a real prior offer only to the ex-friend after removal.
    const delivery = w.events.mock.contexts.at(-1);
    await delivery.event([removed.y.accountId], {type:"consent.updated",state:offer},undefined,undefined,offer);
    await expect.poll(()=>received).toEqual(["consent.updated"]);
    extra.terminate();
""")
(safety / "probe-v3.test.ts").write_text(test)
# U4 with no room cleanup during removal.
races = (safety / "unfriend-races.test.ts").read_text()
(safety / "probe-cleanup.test.ts").write_text("""import {vi} from "vitest";
vi.mock("../rooms/media.js",async original => ({...await original(), queueRoomCleanup:async()=>false}));
""" + races)

