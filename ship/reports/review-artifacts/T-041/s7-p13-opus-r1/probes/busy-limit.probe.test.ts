// F-T-041-2606: the joiner's 10 s limit for a busy phone is not stopped when the controller takes the join.
import { CONNECTED_STATE, incoming, ringing } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { CHOICE, flush, pass, view, world } from "./world";

jest.mock("../../../projects/yaarian/apps/mobile/src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../../../projects/yaarian/apps/mobile/src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));

let t: ReturnType<typeof world>;
beforeEach(() => {
  t = world();
});
afterEach(async () => {
  t.scope.close();
  await t.settleAll();
});

/** The yes comes, a friend rings while the call is read, and the ring is declined `declineAt` ms later. */
async function ringDuringTheRead(declineAt: number) {
  t.runtime.ask(CHOICE);
  await flush();
  await t.accept(1);
  t.controller.handleEvent(ringing(incoming(t.clock)) as never);
  t.gets(1)[0]!.resolve(view(1));
  await flush();
  await pass(t.clock, declineAt);
  const { gen, callId } = t.controller.snapshot();
  t.controller.hangUp(gen, callId);
  await flush();
  t.controller.dismiss(t.controller.snapshot().gen);
}

it("OPEN: a ring declined after 7.5 s, a room that takes 3 s: the accepted call is not ended by this app", async () => {
  await ringDuringTheRead(7_500);
  await pass(t.clock, 1_500);
  expect([t.controller.snapshot().phase, t.runtime.snapshot().phase, t.media.joins.length]).toEqual(["joining", "joining", 1]);
  await pass(t.clock, 1_500);
  expect([t.controller.snapshot().phase, t.runtime.snapshot().phase, t.ends(1).length]).toEqual(["joining", "joining", 0]);
});

it("a ring declined after 7.5 s, a room that takes less than a second: nothing is ended", async () => {
  await ringDuringTheRead(7_500);
  await pass(t.clock, 1_100);
  t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
  await flush();
  await pass(t.clock, 5_000);
  expect([t.controller.snapshot().phase, t.ends(1).length]).toEqual(["active", 0]);
});

it("a ring that lasts longer than 10 s: one End", async () => {
  t.runtime.ask(CHOICE);
  await flush();
  await t.accept(1);
  t.controller.handleEvent(ringing(incoming(t.clock)) as never);
  t.gets(1)[0]!.resolve(view(1));
  await flush();
  await pass(t.clock, 11_000);
  expect(t.ends(1)).toHaveLength(1);
});
