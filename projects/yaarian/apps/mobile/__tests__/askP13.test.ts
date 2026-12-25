// T-041 S7 P13a: the last points of the asker's side (F-T-041-2606 to 2610, 2632), after the round 2 review's probes.
import { PATHS } from "../src/api/endpoints";
import { askWorld, CHOICE, flush, pass, view } from "../test-support/askWorld";
import { ask, failedCreate, req, run, slot, timer } from "../test-support/askHarness";
import { ApiError } from "../src/api/errors";
import { callEvent, CONNECTED_STATE, incoming, ringing } from "../test-support/callFakes";

jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));

const REQUEST_1 = `treq_${"1".repeat(22)}`;
let t: ReturnType<typeof askWorld>;
beforeEach(() => {
  t = askWorld();
});
afterEach(async () => {
  t.scope.close();
  await t.settleAll();
});

const accepted = async () => {
  await t.ask();
  await t.accept(1);
};
const ring = async () => {
  t.controller.handleEvent(ringing(incoming(t.clock)) as never);
  await flush();
};
const closeCallScreen = async () => {
  t.controller.dismiss(t.controller.snapshot().gen);
  await flush();
};
const phases = () => [t.controller.snapshot().phase, t.runtime.snapshot().phase];

describe("F-T-041-2606: the 10 s of a busy phone end when the join is taken", () => {
  /** A friend rings while the call is read, and the ring is declined 7.5 s later. */
  async function declinedRing() {
    await accepted();
    await ring();
    t.gets(1)[0]!.resolve(view(1));
    await flush();
    await pass(t.clock, 7_500);
    const { gen, callId } = t.controller.snapshot();
    t.controller.hangUp(gen, callId);
    await flush();
    await closeCallScreen();
    await pass(t.clock, 1_100);
  }

  it("a room that takes longer than the rest of the 10 s: the accepted call is not ended", async () => {
    await declinedRing();
    expect([...phases(), t.media.joins.length]).toEqual(["joining", "joining", 1]);
    await pass(t.clock, 3_000);
    expect([...phases(), t.ends(1).length]).toEqual(["joining", "joining", 0]);
  });

  it("a room that connects: the call is there", async () => {
    await declinedRing();
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await flush();
    await pass(t.clock, 5_000);
    expect([t.controller.snapshot().phase, t.ends(1).length]).toEqual(["active", 0]);
  });
});

describe("F-T-041-2607: a slow read counts", () => {
  /** Each read of the call is answered `delay` ms after it was sent, unless it was broken off. */
  async function slowReads(delay: number, ms: number) {
    const sentAt = new Map<unknown, number>();
    for (let gone = 0; gone < ms; gone += 100) {
      for (const item of t.gets(1)) {
        if (!sentAt.has(item)) sentAt.set(item, gone);
        if (gone - sentAt.get(item)! >= delay && !item.signal!.aborted) item.resolve(view(1));
      }
      await flush();
      await pass(t.clock, 100);
    }
  }

  it.each([500, 3_200, 5_000, 7_500])("a server that answers every read after %s ms is joined", async (delay) => {
    await accepted();
    await slowReads(delay, 9_000);
    expect([t.media.joins.length, t.ends(1).length]).toEqual([1, 0]);
  });

  it("the first answer of any of the reads counts, and the others are then broken off", async () => {
    await accepted();
    await pass(t.clock, 6_100);
    const reads = t.gets(1);
    expect(reads.map((item) => item.signal!.aborted)).toEqual([false, false, false]);
    reads[0]!.resolve(view(1));
    await flush();
    expect([t.media.joins.length, ...reads.map((item) => item.signal!.aborted)]).toEqual([1, true, true, true]);
  });

  it("with no answer in 8 s it is given up with one End, and nothing stays out", async () => {
    await accepted();
    await pass(t.clock, 8_100);
    expect([t.ends(1).length, ...t.gets(1).map((item) => item.signal!.aborted)]).toEqual([1, true, true, true]);
  });
});

describe("F-T-041-2608: after the End of the 10 s under a ring, the request is never joined again", () => {
  const gone = () => [t.runtime.snapshot().phase, t.ends(1).length];

  it("by a repeated word `accepted`", async () => {
    await ring();
    await accepted();
    await pass(t.clock, 10_500);
    expect(gone()).toEqual(["noCall", 1]);
    await t.accept(1);
    await pass(t.clock, 11_000);
    expect(gone()).toEqual(["noCall", 1]);
  });

  it("by a read that was out when the yes came and is answered after the End", async () => {
    await t.ask();
    await ring();
    await pass(t.clock, 5_100);
    const read = t.of(`GET ${PATHS.talkRequest(REQUEST_1)}`)[0]!;
    await t.accept(1);
    await pass(t.clock, 10_100);
    read.resolve(req({ id: REQUEST_1, status: "accepted", callId: view(1).call.id }));
    await flush();
    expect(gone()).toEqual(["noCall", 1]);
  });
});

describe("F-T-041-2609: the server answers 503 to the create and to the list", () => {
  beforeEach(() => {
    t = askWorld({ down: true });
  });
  const posts = () => t.of(`POST ${PATHS.talkRequests}`);
  const lists = () => t.of(`GET ${PATHS.talkRequests}`);
  const keys = () => posts().map((item) => (item.body as { idempotencyKey: string }).idempotencyKey);

  it("after 20 s the person reads that it was not sent, and `Try again` uses the same key", async () => {
    await t.ask();
    await pass(t.clock, 21_000);
    expect(t.runtime.snapshot().phase).toBe("unsure");
    await pass(t.clock, 2_000);
    expect([t.runtime.snapshot().phase, t.runtime.snapshot().canRetry]).toEqual(["notSent", true]);
    const before = posts().length;
    t.runtime.retry();
    await flush();
    expect([posts().length, new Set(keys()).size, t.runtime.snapshot().phase]).toEqual([before + 1, 1, "sending"]);
  });

  it("with an old key `Try again` reads the list first, and the 20 s count anew", async () => {
    await t.ask();
    await pass(t.clock, 61_000);
    const [sent, read] = [posts().length, lists().length];
    t.runtime.retry();
    await flush();
    expect([posts().length, lists().length, t.runtime.snapshot().phase]).toEqual([sent, read + 1, "unsure"]);
    await pass(t.clock, 19_000);
    expect(t.runtime.snapshot().phase).toBe("unsure");
    await pass(t.clock, 2_000);
    expect(t.runtime.snapshot().phase).toBe("notSent");
  });
});

describe("F-T-041-2632: a request closed under a friend's ring", () => {
  const closedUnderRing = async () => {
    await t.ask();
    await ring();
    const request = req({ id: REQUEST_1, status: "closed" });
    t.bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request } as never);
    await flush();
    expect(t.runtime.snapshot().phase).toBe("noCall");
  };

  it.each(["call.cancelled", "call.expired"] as const)("shows its ending after the ring goes by %s", async (how) => {
    await closedUnderRing();
    t.controller.handleEvent(callEvent(how) as never);
    await flush();
    expect(t.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: how.slice("call.".length) });
    await closeCallScreen();
    expect(t.runtime.snapshot()).toMatchObject({ phase: "noCall", name: CHOICE.name });
  });

  it("shows its ending after I declined the ring", async () => {
    await closedUnderRing();
    const { gen, callId } = t.controller.snapshot();
    t.controller.hangUp(gen, callId);
    await flush();
    await closeCallScreen();
    expect(t.runtime.snapshot().phase).toBe("noCall");
  });

  it("stays silent after a ring that was taken on another phone of mine", async () => {
    await closedUnderRing();
    t.controller.handleEvent(callEvent("call.accepted") as never);
    await flush();
    await closeCallScreen();
    expect(t.runtime.snapshot().phase).toBe("none");
  });
});

describe("F-T-041-2610: what round 2 could break unseen", () => {
  it("`Close` works at `not sent`", async () => {
    t = askWorld({ down: true });
    await t.ask();
    await pass(t.clock, 23_000);
    t.runtime.dismiss();
    expect(t.runtime.snapshot().phase).toBe("none");
  });

  it("the late 403 of a read that was broken off at the network's return counts for nothing", async () => {
    await accepted();
    t.runtime.online();
    await flush();
    t.gets(1)[0]!.reject(new ApiError("forbidden" as never, 403));
    await flush();
    expect(t.runtime.snapshot().phase).toBe("joining");
  });

  it("the network's return during a pause leaves one read out, not two", async () => {
    await accepted();
    t.gets(1)[0]!.reject(new ApiError("network", 0));
    await flush();
    t.runtime.online();
    await pass(t.clock, 2_500);
    expect(t.gets(1)).toHaveLength(2);
  });

  it("a read that hangs uses up no pause", async () => {
    await accepted();
    await pass(t.clock, 3_100);
    for (const item of t.gets(1)) item.reject(new ApiError("network", 0));
    await flush();
    await pass(t.clock, 1_000);
    expect(t.gets(1)).toHaveLength(3);
  });

  it("a refusal with a word after a 503 clears the doubt", () => {
    const refused = { type: "failed", of: "create", failure: { kind: "refused", word: "day_limit" } } as never;
    const done = run([ask, failedCreate("server"), timer("retry", 2), refused]);
    expect([done.state.phase, done.state.attempt!.unclear]).toEqual(["refused", false]);
  });

  it("a 409 under a friend's ring is looked into, not dropped", () => {
    expect(run([ask, slot("ringing"), failedCreate("conflict")]).state.phase).toBe("unsure");
  });
});
