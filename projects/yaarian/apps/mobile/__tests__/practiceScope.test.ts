// T-041 S7 P4c: the factory. The real scope, API builders, joiner, runtime and call controller; a stand-in server and room.
import { AppState } from "react-native";

import { PATHS } from "../src/api/endpoints";
import { ApiError } from "../src/api/errors";
import { createPracticeCallApi, type CallApi } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import type { CallRuntime } from "../src/calls/callRuntime";
import { EventBus } from "../src/events/bus";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { SessionScope } from "../src/sync/sessionScope";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import { CALL, req, yes } from "../test-support/askHarness";
import { CONNECTED_STATE, elapse, FakeApi, FakeClock, FakeMedia, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";

const mockSwitch = { on: true };
jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => mockSwitch.on }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));

const VIEW = {
  call: {
    id: CALL, kind: "practice", requestId: yes.id, caller: ME, callee: FRIEND, language: "ur", state: "accepted",
    createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
  },
};
const CHOICE = { to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" } as const;

let hanging: (() => void)[] = [];
/** The real request timers are cleared only by an answer. */
afterEach(async () => {
  for (const fail of hanging) fail();
  hanging = [];
  await settle();
});

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const sent: string[] = [];
  const posts = { conflict: false, hangRead: false };
  /** What a read of the list brings; without it the read hangs like the rest. */
  const lists: { open: unknown[] | null } = { open: null };
  /** My switch at the server; null: the own state hangs like the rest. */
  const mine: { requestsOn: boolean | null } = { requestsOn: null };
  const send = jest.fn((request: { method: string; path: string; body?: unknown }): Promise<unknown> => {
    const line = `${request.method} ${request.path}`;
    sent.push(line);
    if (request.path === PATHS.myPractice && mine.requestsOn !== null) {
      if (request.method === "PUT") mine.requestsOn = (request.body as { requestsOn: boolean }).requestsOn;
      return Promise.resolve({ state: "ready", requestsOn: mine.requestsOn });
    }
    if (line === `POST ${PATHS.talkRequests}`) {
      return posts.conflict ? Promise.reject(new ApiError("conflict", 409)) : Promise.resolve(req());
    }
    if (line === `GET /v1/calls/${CALL}` && !posts.hangRead) return Promise.resolve(VIEW);
    if (line === `GET ${PATHS.talkRequests}` && lists.open !== null) return Promise.resolve({ items: lists.open });
    // "End" and every read of a request hang, until the test is over.
    return new Promise((_, reject) => hanging.push(() => reject(new ApiError("network", 0))));
  });
  const scope = new SessionScope({ api: { send } as never, bus, schedule: clock.setTimer });
  const controller = new CallController({
    api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: createPracticeCallApi(scope.api),
    selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  bus.subscribe((event) => controller.handleEvent(event));
  const requestMicrophone = jest.fn(() => Promise.resolve<"granted" | "denied">("granted"));
  const calls = { controller, requestMicrophone } as unknown as CallRuntime;
  const make = () => practiceRuntimeFor(scope, { selfId: ME, calls, now: clock.now, setTimer: clock.setTimer });
  const ends = () => sent.filter((line) => line === `POST /v1/calls/${CALL}/actions`);
  const made = () => sent.filter((line) => line === `POST ${PATHS.talkRequests}`);
  return { clock, bus, media, sent, posts, lists, mine, send, scope, controller, calls, make, ends, made, requestMicrophone };
}

async function accepted(t: ReturnType<typeof world>) {
  const runtime = t.make()!;
  runtime.ask(CHOICE);
  await settle();
  t.bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request: yes } as never);
  await settle();
  return runtime;
}

beforeEach(() => {
  mockSwitch.on = true;
});

describe("the switch", () => {
  it("off: nothing is created, asked, timed or listened to", () => {
    mockSwitch.on = false;
    const t = world();
    const spies = [jest.spyOn(t.scope, "owned"), jest.spyOn(t.bus, "subscribe"), jest.spyOn(t.controller, "subscribe")];
    const setTimer = jest.fn(() => () => undefined);
    expect(practiceRuntimeFor(t.scope, { selfId: ME, calls: t.calls, setTimer })).toBeNull();
    expect([...spies, setTimer, t.send].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0, 0]);
  });

  it("on: one runtime per session, and none without calls or after the session", () => {
    const t = world();
    expect(t.make()).toBe(t.make());
    expect(practiceRuntimeFor(t.scope, { selfId: ME, calls: null })).toBeNull();
    t.scope.close();
    expect(t.make()).toBeNull();
  });
});

describe("put together", () => {
  it("asks, reads the call and joins it, with no End", async () => {
    const t = world();
    const runtime = await accepted(t);
    expect(t.controller.snapshot()).toMatchObject({ phase: "joining", callId: CALL, practice: { peerName: "chai_lover" } });
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await settle();
    expect([runtime.snapshot().phase, t.ends()]).toEqual(["none", []]);
  });

  it.each(["before", "after"])("hears a friend's ring that came %s it was made, and reads no call under it", async (when) => {
    const t = world();
    const ring = () => t.controller.handleEvent(ringing(incoming(t.clock)) as never);
    if (when === "before") ring();
    t.make();
    if (when === "after") ring();
    const runtime = await accepted(t);
    expect([runtime.snapshot().phase, t.sent.filter((line) => line.startsWith("GET /v1/calls/"))]).toEqual(["joining", []]);
  });

  it("Cancel while connecting takes the join back: the controller's one End, and no ended screen", async () => {
    const t = world();
    const runtime = await accepted(t);
    runtime.cancel();
    await settle();
    expect([t.ends().length, t.controller.snapshot().overlay, runtime.snapshot().phase]).toEqual([1, false, "none"]);
  });

  it("F-T-041-2252: a 409 while the failed join's End is still out is asked once more after 2 s", async () => {
    const t = world();
    const runtime = await accepted(t);
    t.media.joins[0]!.reject(new Error("no room"));
    await settle();
    t.posts.conflict = true;
    runtime.ask(CHOICE);
    await settle();
    expect([t.ends().length, t.made().length, runtime.snapshot().phase]).toEqual([1, 2, "sending"]);
    await elapse(t.clock, 2_000);
    expect(t.made()).toHaveLength(3);
  });
});

describe("F-T-041-2372: the two wires of End are real", () => {
  it("a yes that crosses my Cancel is ended", async () => {
    const t = world();
    const runtime = t.make()!;
    runtime.ask(CHOICE);
    await settle();
    runtime.cancel();
    t.bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request: yes } as never);
    await settle();
    expect(t.ends()).toHaveLength(1);
  });

  it("a read that never answers ends in the joiner's End", async () => {
    const t = world();
    t.posts.hangRead = true;
    await accepted(t);
    await elapse(t.clock, 8_000);
    expect(t.ends()).toHaveLength(1);
  });
});

describe("the microphone of a session (T-041 S7 P10a)", () => {
  it("is the calls' question, the same for both sides", async () => {
    const t = world();
    const session = t.make()!;
    await expect(session.microphone()).resolves.toBe(true);
    await expect(session.answer.microphone()).resolves.toBe(true);
    t.requestMicrophone.mockResolvedValueOnce("denied");
    await expect(session.microphone()).resolves.toBe(false);
    expect(t.requestMicrophone).toHaveBeenCalledTimes(3);
  });

  it("F-T-041-2563: is one question for both sides while it is up", async () => {
    const t = world();
    const session = t.make()!;
    await Promise.all([session.microphone(), session.answer.microphone()]);
    expect(t.requestMicrophone).toHaveBeenCalledTimes(1);
  });

  it("F-T-041-2561: the session at the front again lets a lost question go", async () => {
    const t = world();
    t.requestMicrophone.mockReturnValueOnce(new Promise(() => undefined));
    const session = t.make()!;
    const first = session.microphone();
    session.foreground();
    await expect(session.microphone()).resolves.toBe(true);
    await elapse(t.clock, 2_000);
    await expect(first).resolves.toBe(false);
    expect(t.requestMicrophone).toHaveBeenCalledTimes(2);
  });

  it("F-T-041-2659: the app at the front again reads my own state", async () => {
    const t = world();
    t.mine.requestsOn = true;
    const session = t.make()!;
    await settle();
    const before = t.sent.filter((line) => line === `GET ${PATHS.myPractice}`).length;
    t.mine.requestsOn = false;
    session.foreground();
    await settle();
    expect([t.sent.filter((line) => line === `GET ${PATHS.myPractice}`).length - before, session.own.requestsOn()]).toEqual([1, false]);
  });

  it("is not asked while the app is in the background", async () => {
    const t = world();
    // The test setup of React Native has a function there; the app reads a word.
    const phone = AppState as unknown as { currentState: unknown };
    const before = phone.currentState;
    phone.currentState = "background";
    await expect(t.make()!.microphone()).resolves.toBe(false);
    expect(t.requestMicrophone).not.toHaveBeenCalled();
    phone.currentState = before;
  });
});

describe("asking a person whose request I put away (F-T-041-2417)", () => {
  const theirs = req({ id: `treq_${"U".repeat(22)}`, requester: FRIEND, recipient: ME });

  /** Their card was up, I said "Not now", and the server does not answer the decline. */
  async function putAway() {
    const t = world();
    const runtime = t.make()!;
    const model = createPracticeCard(runtime.answer, t.clock.setTimer);
    model.start();
    t.bus.publish({ v: 1, eventId: "evt", type: "talk.request.received", request: theirs } as never);
    await elapse(t.clock, 10_000); // the name is given up, the card comes and its first second passes
    model.notNow(theirs.id);
    await settle();
    expect(runtime.answer.snapshot().card).toBeNull();
    t.lists.open = [theirs];
    return { ...t, runtime, model };
  }

  it("draws their card again from the list of my 409, and its first second counts anew", async () => {
    const t = await putAway();
    t.posts.conflict = true;
    t.runtime.ask(CHOICE);
    await elapse(t.clock, 10);
    expect([t.runtime.answer.snapshot().card?.id, t.runtime.snapshot().phase]).toEqual([theirs.id, "none"]);
    t.model.yes(theirs.id);
    await settle();
    expect(t.runtime.answer.snapshot().connecting).toBe(false);
  });

  it("no other list draws it", async () => {
    const t = await putAway();
    t.runtime.online();
    t.runtime.foreground();
    await elapse(t.clock, 100);
    expect(t.runtime.answer.snapshot().card).toBeNull();
  });
});

describe("my switch off and a card that is up (T-041 S7 P8c)", () => {
  it("changes nothing about the card", async () => {
    const t = world();
    t.mine.requestsOn = true;
    const runtime = t.make()!;
    const theirs = req({ id: `treq_${"U".repeat(22)}`, requester: FRIEND, recipient: ME });
    t.bus.publish({ v: 1, eventId: "evt", type: "talk.request.received", request: theirs } as never);
    await elapse(t.clock, 10_000);
    const before = runtime.answer.snapshot();
    expect(before.card?.id).toBe(theirs.id);
    await expect(runtime.own.setRequests(false)).resolves.toBeNull();
    await settle();
    expect([t.mine.requestsOn, runtime.own.requestsOn()]).toEqual([false, false]);
    expect(runtime.answer.snapshot()).toBe(before);
  });
});
