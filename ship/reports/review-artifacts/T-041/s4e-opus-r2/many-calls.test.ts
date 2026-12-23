/** Many calls with the other person coming and going: nothing is left running, and nothing changes after the end. */
import { callOverlayModel } from "../../projects/yaarian/apps/mobile/src/viewmodel/callUi";
import { CONNECTED_STATE, callEvent, endedEvent, makeHarness, ringingOutgoing, settle } from "../../projects/yaarian/apps/mobile/test-support/callFakes";

const ABSENT = { ...CONNECTED_STATE, peerPresent: false };
const callId = (n: number) => `call_${String(n).padStart(22, "A")}`;

test("40 calls with short and long absences leave no timer, no listener and no late text", async () => {
  const h = makeHarness();
  const texts: (string | undefined)[] = [];
  h.controller.subscribe((s) => texts.push(callOverlayModel(s, { peerLabel: "Sana", acceptEnabled: true })?.status));
  for (let n = 0; n < 40; n += 1) {
    const id = callId(n);
    await ringingOutgoing(h, { id: id as never });
    h.controller.handleEvent(callEvent("call.accepted", id));
    await settle();
    const room = h.media.handle(n % 2 === 0 ? CONNECTED_STATE : ABSENT);
    h.media.joins.at(-1)!.resolve(room);
    await settle();
    expect(h.controller.snapshot().phase).toBe("active");
    room.change(CONNECTED_STATE);
    texts.length = 0;
    for (const gap of [1_999, 1_999, 2_000, 2_001]) {
      room.change(ABSENT);
      h.clock.advance(gap);
      room.change(CONNECTED_STATE);
      h.clock.advance(500);
    }
    expect(texts.filter((t) => t === "Sana is not connected. Waiting…")).toHaveLength(2);
    room.change(ABSENT); // a timer is pending at the end
    if (n % 3 === 0) h.controller.handleEvent(endedEvent(id));
    else if (n % 3 === 1) h.controller.hangUp(h.controller.snapshot().gen, id);
    else room.change({ ...ABSENT, roomConnected: false });
    expect(h.controller.snapshot().phase).toBe("ended");
    expect([h.clock.pendingTimers(), room.listenerCount(), room.released]).toEqual([0, 0, 1]);
    const count = texts.length;
    room.change(CONNECTED_STATE);
    h.clock.advance(60_000);
    expect(texts).toHaveLength(count);
    h.controller.dismiss(h.controller.snapshot().gen);
  }
});
