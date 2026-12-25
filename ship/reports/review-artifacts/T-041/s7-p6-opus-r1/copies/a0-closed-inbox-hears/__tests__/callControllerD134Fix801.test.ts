import { FRIEND, callEvent, endedEvent, makeHarness, ringingOutgoing, settle } from "../test-support/callFakes";

/** F-T-015-801 (D-134): one owner releases the room handle, whichever of GET cancellation, Block and destroy runs first. */
async function joiningWithReadInFlight() {
  const h = makeHarness();
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  h.controller.refresh();
  const handle = h.media.handle();
  const release = jest.spyOn(handle, "release");
  return { h, handle, release, abortRead: (run: () => void) => h.api.last("get").signal!.addEventListener("abort", run) };
}

test("801 destroy re-entering from the cancelled GET still releases the connected handle once", async () => {
  const { h, handle, release, abortRead } = await joiningWithReadInFlight();
  abortRead(() => h.controller.destroy());
  h.media.joins[0]!.resolve(handle);
  await settle();
  expect(release).toHaveBeenCalledTimes(1);
  expect(h.controller.snapshot().phase).toBe("idle");
});

test("801 the handle is released exactly once however many teardown paths run afterwards", async () => {
  const { h, handle, release, abortRead } = await joiningWithReadInFlight();
  abortRead(() => void h.controller.blockPeer(FRIEND));
  h.media.joins[0]!.resolve(handle);
  await settle();
  expect(release).toHaveBeenCalledTimes(1);
  h.controller.handleEvent(endedEvent());
  void h.controller.blockPeer(FRIEND);
  h.controller.refresh();
  h.controller.destroy();
  h.controller.destroy();
  await settle();
  expect(release).toHaveBeenCalledTimes(1);
  expect(h.media.releases).toHaveLength(1);
});

test("801 without re-entry the handle is owned by the active call and released once on hang-up", async () => {
  const { h, handle, release } = await joiningWithReadInFlight();
  h.media.joins[0]!.resolve(handle);
  await settle();
  expect(h.controller.snapshot().phase).toBe("active");
  expect(release).not.toHaveBeenCalled();
  const { gen, callId } = h.controller.snapshot();
  h.controller.hangUp(gen, callId);
  h.controller.destroy();
  expect(release).toHaveBeenCalledTimes(1);
});
