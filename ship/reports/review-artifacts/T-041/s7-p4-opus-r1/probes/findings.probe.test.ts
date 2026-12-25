// What should hold. A red test here is a finding (F-T-041-2346 and up). The switch is put on for the test only.
import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { CONNECTED_STATE, incoming, ringing } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { call, CHOICE, flush, pass, view, world } from "./world";

jest.mock("../../../projects/yaarian/apps/mobile/src/calls/rollout", () => ({
  ...jest.requireActual<object>("../../../projects/yaarian/apps/mobile/src/calls/rollout"), PRACTICE_SCREENS_ENABLED: true,
}));
jest.mock("expo-crypto", () => {
  let n = 0;
  return { randomUUID: () => `11111111-1111-4111-8111-${String((n += 1)).padStart(12, "0")}` };
});
jest.mock("expo-secure-store", () => ({}));

let t: ReturnType<typeof world>;
beforeEach(() => {
  t = world();
});
afterEach(async () => {
  t.scope.close();
  await t.settleAll();
});

/** The first request is accepted, its join fails after `ms`, and the person closes the ending. */
async function firstJoinFails(ms: number) {
  t.runtime.ask(CHOICE);
  await flush();
  await t.accept(1);
  t.gets(1)[0]!.resolve(view(1));
  await flush();
  await pass(t.clock, ms);
  t.media.joins[0]!.reject(new Error("no room"));
  await flush();
  t.ends(1)[0]?.resolve(view(1, "ended"));
  await flush();
  expect(t.runtime.snapshot().phase).toBe("noCall");
  t.runtime.dismiss();
}

describe("the 25 s net of an earlier join", () => {
  it("does not end the next call while that one is being read", async () => {
    await firstJoinFails(15_000);
    t.runtime.ask(CHOICE);
    await flush();
    await pass(t.clock, 9_800); // 24.8 s after the first join was held
    await t.accept(2);
    await pass(t.clock, 400); // the read takes 0.4 s
    t.gets(2)[0]!.resolve(view(2));
    await flush();
    expect({ ends: t.ends(2).length, phase: t.runtime.snapshot().phase, slot: t.controller.snapshot().phase }).toEqual({ ends: 0, phase: "joining", slot: "joining" });
  });

  it("does not end the next call after a short first call that went well (good network)", async () => {
    t.runtime.ask(CHOICE);
    await flush();
    await t.accept(1);
    t.gets(1)[0]!.resolve(view(1));
    await flush();
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await flush();
    await pass(t.clock, 12_000);
    const { gen, callId } = t.controller.snapshot();
    t.controller.hangUp(gen, callId);
    t.ends(1)[0]!.resolve(view(1, "ended"));
    await flush();
    t.controller.dismiss(t.controller.snapshot().gen);
    t.runtime.ask(CHOICE);
    await flush();
    await pass(t.clock, 12_800); // 24.8 s after the first join was held
    await t.accept(2);
    await pass(t.clock, 400);
    t.gets(2)[0]!.resolve(view(2));
    await flush();
    expect({ ends: t.ends(2).length, phase: t.runtime.snapshot().phase, slot: t.controller.snapshot().phase }).toEqual({ ends: 0, phase: "joining", slot: "joining" });
  });

  it("does not end the next call while a friend's ring holds the phone", async () => {
    await firstJoinFails(15_000);
    t.runtime.ask(CHOICE);
    await flush();
    await pass(t.clock, 7_000); // 22 s
    await t.accept(2);
    t.controller.handleEvent(ringing(incoming(t.clock)) as never);
    t.gets(2)[0]!.resolve(view(2));
    await flush();
    await pass(t.clock, 4_000); // 26 s: 4 of the 10 s of waiting
    expect(t.ends(2)).toHaveLength(0);
  });
});

describe("the read of the call", () => {
  it("is repeated when the first one hangs and the network is back", async () => {
    t.runtime.ask(CHOICE);
    await flush();
    await t.accept(1);
    await pass(t.clock, 3_000);
    t.runtime.online();
    t.runtime.foreground();
    await pass(t.clock, 4_900);
    expect(t.gets(1).length).toBeGreaterThan(1);
  });
});

describe("a yes while a ring that began before it goes on", () => {
  it("is given back with one End after 10 s, as when the ring came a moment later", async () => {
    t.controller.handleEvent(ringing(incoming(t.clock)) as never);
    t.runtime.ask(CHOICE);
    await flush();
    await t.accept(1);
    await pass(t.clock, 11_000);
    expect([t.runtime.snapshot().phase, t.ends(1).length]).toEqual(["noCall", 1]);
  });
});

describe("sign-out", () => {
  it("waits for the joiner's own End that is still out", async () => {
    t.runtime.ask(CHOICE);
    await flush();
    await t.accept(1);
    await pass(t.clock, 8_000); // the read never answers: the joiner sends its End
    expect(t.ends(1)).toHaveLength(1);
    let out = false;
    void t.runtime.finish().then(() => (out = true));
    await flush();
    expect(out).toBe(false);
  });
});

describe("a Cancel from inside a drawing", () => {
  it("while the controller is taking the join ends the join too", async () => {
    t.controller.subscribe((snapshot) => {
      if (snapshot.phase === "joining") t.runtime.cancel();
    });
    t.runtime.ask(CHOICE);
    await flush();
    await t.accept(1);
    t.gets(1)[0]!.resolve(view(1));
    await flush();
    expect({ ends: t.ends(1).length, slot: t.controller.snapshot().phase }).toEqual({ ends: 1, slot: "idle" });
  });
});

describe("the door", () => {
  it("`ask` says false when the tap is not taken", async () => {
    t.runtime.ask(CHOICE);
    await flush();
    expect(t.runtime.snapshot().phase).toBe("waiting");
    expect(t.runtime.ask({ ...CHOICE, name: "other" })).toBe(false);
  });
});

describe("holds (controls)", () => {
  it("the first join's net is not needed after `joined`: a second call is joined", async () => {
    t.runtime.ask(CHOICE);
    await flush();
    await t.accept(1);
    t.gets(1)[0]!.resolve(view(1));
    await flush();
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await flush();
    expect([t.runtime.snapshot().phase, t.controller.snapshot().phase]).toEqual(["none", "active"]);
    await pass(t.clock, 26_000);
    expect([t.ends(1).length, t.controller.snapshot().phase]).toEqual([0, "active"]);
  });

  it("a 401 during the join sends nothing afterwards", async () => {
    t.runtime.ask(CHOICE);
    await flush();
    await t.accept(1);
    const before = t.sent.length;
    t.scope.close();
    t.gets(1)[0]!.reject(new ApiError("unauthorized", 401));
    await pass(t.clock, 30_000);
    expect([t.sent.length, t.runtime.snapshot().name, call(1).length]).toEqual([before, null, 27]);
  });
});
