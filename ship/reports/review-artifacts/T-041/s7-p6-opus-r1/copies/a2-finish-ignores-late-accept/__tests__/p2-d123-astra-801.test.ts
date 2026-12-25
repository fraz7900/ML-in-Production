import { FRIEND, callEvent, makeHarness, ringingOutgoing, settle } from "../test-support/callFakes";

test("801 a connected handle survives neither Block during GET cancellation nor subsequent destruction", async () => {
  const h = makeHarness();
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  h.controller.refresh();
  h.api.last("get").signal!.addEventListener("abort", () => {
    void h.controller.blockPeer(FRIEND);
  });
  const handle = h.media.handle();
  const release = jest.spyOn(handle, "release");
  h.media.joins[0]!.resolve(handle);
  await settle();
  expect(h.blocks).toHaveLength(1);
  h.controller.destroy();
  expect(release).toHaveBeenCalledTimes(1);
});
