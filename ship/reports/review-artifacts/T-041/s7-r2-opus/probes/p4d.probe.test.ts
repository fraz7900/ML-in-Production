// Round 2, P4d: what the fixes might have broken. OPEN = shows a point; the others are expected to be green.
import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { incoming, ringing } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { CALL, ask, event, failedCreate, of, replied, req, run, slot, timer, yes } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { CHOICE, flush, pass, treq, view, world } from "./world";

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
const accepted = async (n: number) => {
  t.runtime.ask(CHOICE);
  await flush();
  await t.accept(n);
};

/** Each read of the call is answered `delay` ms after it was sent, unless it was broken off. */
async function slowReads(delay: number, ms: number) {
  const seen = new Map<unknown, number>();
  for (let gone = 0; gone < ms; gone += 100) {
    for (const item of t.gets(1)) {
      if (!seen.has(item)) seen.set(item, gone);
      if (gone - seen.get(item)! >= delay && !item.signal!.aborted) item.resolve(view(1));
    }
    await flush();
    await pass(t.clock, 100);
  }
}

it.each([500, 2_500])("a read that takes %s ms joins", async (delay) => {
  await accepted(1);
  await slowReads(delay, 9_000);
  expect([t.media.joins.length, t.ends(1).length]).toEqual([1, 0]);
});
it.each([3_200, 5_000, 7_500])("OPEN: a read that takes %s ms joins, as it did before P4d", async (delay) => {
  await accepted(1);
  await slowReads(delay, 9_000);
  expect([t.media.joins.length, t.ends(1).length]).toEqual([1, 0]);
});

it("OPEN: after the End of the 10 s under a ring, a repeated word `accepted` starts no second join and no second End", async () => {
  t.controller.handleEvent(ringing(incoming(t.clock)) as never);
  await accepted(1);
  await pass(t.clock, 10_500);
  expect([t.runtime.snapshot().phase, t.ends(1).length]).toEqual(["noCall", 1]);
  await t.accept(1);
  await pass(t.clock, 11_000);
  expect([t.runtime.snapshot().phase, t.ends(1).length]).toEqual(["noCall", 1]);
});
it("OPEN: the same by a read that was out when the yes came and is answered after the End", async () => {
  t.runtime.ask(CHOICE);
  await flush();
  t.controller.handleEvent(ringing(incoming(t.clock)) as never);
  await pass(t.clock, 5_100);
  const read = t.of(`GET /v1/talk-requests/${treq(1)}`)[0]!;
  await t.accept(1);
  await pass(t.clock, 9_500);
  const before = t.ends(1).length;
  await pass(t.clock, 600);
  read.resolve(req({ id: treq(1), status: "accepted", callId: view(1).call.id }));
  await flush();
  expect([before, t.runtime.snapshot().phase, t.ends(1).length]).toEqual([0, "noCall", 1]);
});
it("the machine alone: the repeated word after the slot's End", () => {
  const done = run([ask, replied(req()), slot("ringing"), event(yes), timer("slot", 11), event(yes)]);
  expect(of(done.all, "endCall")).toEqual([{ type: "endCall", callId: CALL }]);
  process.stdout.write(`after the repeated word: ${done.state.phase}\n`);
});

it("OPEN?: when every request is answered 503, the person is told that it was not sent", async () => {
  const done = run([ask, failedCreate("server"), timer("retry", 2), failedCreate("server"),
    { type: "failed", of: "list", asked: 1, failure: { kind: "server" } } as never, timer("list", 4),
    { type: "failed", of: "list", asked: 2, failure: { kind: "server" } } as never, timer("list", 8),
    { type: "failed", of: "list", asked: 3, failure: { kind: "server" } } as never]);
  process.stdout.write(`after 3 lists with 503: ${done.state.phase} offline=${String(done.state.offline)}\n`);
  expect(done.state.phase).toBe("notSent");
});

it("sign-out with a read out, with the network gone: ends within the scope's 5 s", async () => {
  await accepted(1);
  let out = false;
  void t.scope.drain().then(() => (out = true));
  await pass(t.clock, 5_200);
  expect([out, t.ends(1).length]).toEqual([true, 1]);
});

// Skipped: my setup never brought the moment about (no `idle` is told there), so it says nothing.
it.skip("a Cancel from a listener while an older ended slot is cleared leaves no join behind", async () => {
  // First join fails without a screen, so the slot is `ended` and is cleared inside the next joinPractice.
  await accepted(1);
  t.gets(1)[0]!.resolve(view(1));
  await flush();
  t.media.joins[0]!.reject(new Error("no room"));
  await flush();
  t.ends(1)[0]?.resolve(view(1, "ended"));
  await flush();
  t.runtime.dismiss();
  t.runtime.ask(CHOICE);
  await flush();
  await t.accept(2);
  let once = false;
  const phases: string[] = [];
  t.controller.subscribe((shot) => {
    phases.push(shot.phase);
    if (shot.phase === "idle" && !once) {
      once = true;
      t.runtime.cancel();
    }
  });
  t.gets(2)[0]!.resolve(view(2));
  await flush();
  process.stdout.write(`cleared: once=${String(once)} phases=${phases.join(",")}\n`);
  expect([t.controller.snapshot().phase, t.ends(2).length]).toEqual(["idle", 1]);
});

it("an answer to a read that was broken off counts for nothing", async () => {
  await accepted(1);
  t.runtime.online();
  await flush();
  t.gets(1)[0]!.reject(new ApiError("forbidden" as never, 403));
  await flush();
  expect(t.runtime.snapshot().phase).toBe("joining");
});
