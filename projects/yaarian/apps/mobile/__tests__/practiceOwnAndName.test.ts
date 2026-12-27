// T-041 S7 P6b2: the asker's name on a card, and my own practice state.
import { ApiError } from "../src/api/errors";
import type { PracticeCallApi } from "../src/calls/callApi";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerRuntime } from "../src/practice/AnswerRuntime";
import { createAskerNames } from "../src/practice/askerNames";
import { createOwnState, type OwnStateWord } from "../src/practice/ownState";
import type { PracticeApi } from "../src/practice/practiceApi";
import { createShown } from "../src/practice/runtimeParts";
import { req } from "../test-support/askHarness";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const CARD = req({ requester: FRIEND, recipient: ME });

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const profiles: ReturnType<typeof deferred<{ handle: string }>>[] = [];
  const hang = (): Promise<never> => new Promise(() => undefined);
  const runtime = createAnswerRuntime({
    api: { create: hang, one: () => Promise.resolve(CARD), list: hang, act: hang, ownState: hang, setRequests: hang } as PracticeApi,
    calls: { accept: hang, get: hang, end: hang } as PracticeCallApi,
    bus, selfId: ME, now: clock.now, setTimer: clock.setTimer,
    joiner: { join: () => undefined, busy: () => undefined, stop: () => null, close: () => undefined },
    subscribeBlocks: () => () => undefined,
    readProfile: () => {
      profiles.push(deferred<{ handle: string }>());
      return profiles.at(-1)!.promise;
    },
  });
  const publish = async (request: object) => {
    bus.publish({ v: 1, eventId: "evt", type: "talk.request.received", request } as unknown as BusEvent);
    await settle();
  };
  const seen = () => {
    const { card, name } = runtime.snapshot();
    return [card?.id ?? null, name];
  };
  const answer = async (handle: string) => {
    profiles.at(-1)!.resolve({ handle });
    await settle();
  };
  return { clock, runtime, profiles, publish, seen, answer };
}

describe("the name on a card", () => {
  it("draws the card with the name, read once", async () => {
    const t = world();
    await t.publish(CARD);
    expect(t.seen()).toEqual([null, null]);
    await t.answer("chai_lover");
    await t.publish(CARD);
    t.runtime.yes(CARD.id);
    expect([t.runtime.snapshot().name, t.profiles.length]).toEqual(["chai_lover", 1]);
  });

  it("reads the name of a request that comes during a call at once, and nothing when the call ends", async () => {
    const t = world();
    t.runtime.callSlot("talking");
    await t.publish(CARD);
    expect(t.profiles).toHaveLength(1);
    await t.answer("chai_lover");
    t.runtime.callSlot("free");
    await settle(); // the card's fresh read
    expect([t.seen(), t.profiles.length]).toEqual([[CARD.id, "chai_lover"], 1]);
  });

  it("after 1.5 s says Someone and keeps to it", async () => {
    const t = world();
    await t.publish(CARD);
    await elapse(t.clock, 1_499);
    expect(t.seen()).toEqual([null, null]);
    await elapse(t.clock, 1);
    expect(t.seen()).toEqual([CARD.id, "Someone"]);
    await t.answer("chai_lover");
    expect(t.seen()).toEqual([CARD.id, "Someone"]);
  });

  it("says Someone at once when the profile cannot be read", async () => {
    const t = world();
    await t.publish(CARD);
    t.profiles[0]!.reject(new ApiError("not_found", 404));
    await settle();
    expect(t.seen()).toEqual([CARD.id, "Someone"]);
  });

  it("keeps no name that comes after the session's names are forgotten", async () => {
    const answer = deferred<{ handle: string }>();
    const names = createAskerNames(() => answer.promise, (_, run) => run(new AbortController().signal), () => undefined);
    names.want(CARD);
    names.forget();
    answer.resolve({ handle: "chai_lover" });
    await settle();
    expect(names.handle(CARD.id)).toBeUndefined();
  });

  it.each(["finish", "close"] as const)("shows nothing when the name comes after %s", async (end) => {
    const t = world();
    await t.publish(CARD);
    void t.runtime[end]();
    await t.answer("chai_lover");
    expect(t.seen()).toEqual([null, null]);
  });
});

describe("my own practice state", () => {
  function own() {
    const reads: ReturnType<typeof deferred<OwnStateWord>>[] = [];
    const state = createOwnState(
      () => {
        reads.push(deferred<OwnStateWord>());
        return reads.at(-1)!.promise.then((word) => ({ state: word, requestsOn: null }));
      },
      () => Promise.reject(new Error("not saved")),
    );
    const told: unknown[] = [];
    state.subscribe((word) => told.push(word));
    return { reads, state, told };
  }

  it("keeps the latest read's answer, also when an earlier one comes later; a failed read changes nothing", async () => {
    const t = own();
    t.state.read();
    t.state.read();
    t.reads[1]!.resolve("practice_off");
    t.reads[0]!.resolve("ready");
    await settle();
    t.state.read();
    t.reads[2]!.reject(new ApiError("network", 0));
    await settle();
    expect([t.state.get(), t.told]).toEqual(["practice_off", ["practice_off"]]);
  });

  it("F-T-041-2408: the start's read answers and the socket's read fails: the state is known", async () => {
    const t = own();
    t.state.read();
    t.state.read();
    t.reads[0]!.resolve("ready");
    t.reads[1]!.reject(new ApiError("network", 0));
    await settle();
    expect(t.state.get()).toBe("ready");
  });

  it.each([
    ["practice_off", 1],
    ["email_not_confirmed", 1],
    ["day_limit", 0],
    ["not_available", 0],
  ] as const)("a create or an accept refused with %s reads it %i times, and the refusal passes on", async (word, reads) => {
    const t = own();
    const refusal = new ApiError(word, 409);
    await expect(t.state.watching(Promise.reject(refusal))).rejects.toBe(refusal);
    expect(t.reads).toHaveLength(reads);
  });

  it("F-T-041-2463: a screen that throws keeps nobody else from the state and does not break off the sign-out", async () => {
    const t = own();
    const later: unknown[] = [];
    t.state.subscribe(() => {
      throw new Error("screen");
    });
    t.state.subscribe((word) => later.push(word));
    t.state.read();
    t.reads[0]!.resolve("ready");
    await settle();
    expect(() => t.state.close()).not.toThrow();
    expect(later).toEqual(["ready", null]);
  });

  it("F-T-041-2462: a runtime's screen that throws keeps the next one from nothing", () => {
    const shown = createShown({ word: "one" });
    const heard: unknown[] = [];
    shown.subscribe(() => {
      throw new Error("screen");
    });
    shown.subscribe((snapshot) => heard.push(snapshot.word));
    shown.publish({ word: "two" });
    expect(heard).toEqual(["two"]);
  });

  it("forgets and reads nothing once closed", async () => {
    const t = own();
    t.state.read();
    t.reads[0]!.resolve("ready");
    await settle();
    t.state.read();
    t.state.close();
    t.reads[1]!.resolve("practice_off");
    await settle();
    t.state.read();
    expect([t.state.get(), t.reads.length]).toEqual([null, 2]);
  });
});
