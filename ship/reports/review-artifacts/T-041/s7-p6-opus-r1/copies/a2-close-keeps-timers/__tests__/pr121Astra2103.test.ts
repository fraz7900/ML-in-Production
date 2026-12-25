// F-T-014-2103. A marked recovery GET cannot extend or change the original intent.
import * as staleFakes from "../test-support/callFakes";

test.each(["identity", "deadline"] as const)("rejects stale positive recovery evidence at %s", async (which) => {
  const h = staleFakes.makeHarness();
  const { call } = await staleFakes.acceptingCall(h);
  h.api.last("accept").reject(staleFakes.apiError("internal", 500));
  await staleFakes.settle();
  if (which === "deadline") h.clock.skip(60_000);
  const id = which === "identity" ? staleFakes.CALL_B : call.id;
  h.api.last("get").resolve(staleFakes.view({ ...call, id, state: "accepted" }, true));
  await staleFakes.settle();
  expect(h.media.joins).toHaveLength(0);
  expect(h.log).not.toContain("api:token");
  expect(h.api.of("end")).toHaveLength(0);
  expect(h.controller.snapshot().endedReason).toBe(which === "identity" ? "mismatch" : "expired");
});
