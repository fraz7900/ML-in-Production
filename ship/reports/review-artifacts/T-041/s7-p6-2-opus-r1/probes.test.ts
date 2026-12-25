// Review of T-041 S7 P6b2, P6b3a, P6b3b: single cases. The world of `practiceMeeting.test.ts`, with every profile read counted.
// A name that begins with OPEN is a case that the code at e99b8268 does not hold.
import { PATHS } from "../src/api/endpoints";
import { ApiError } from "../src/api/errors";
import { createPracticeCallApi, type CallApi } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import type { CallRuntime } from "../src/calls/callRuntime";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createOwnState, type OwnStateWord } from "../src/practice/ownState";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL, req } from "../test-support/askHarness";
import { CONNECTED_STATE, elapse, FakeApi, FakeClock, FakeMedia, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));

const OTHER = "acct_EEEEEEEEEEEEEEEEEEEEEE";
const THIRD = "acct_GGGGGGGGGGGGGGGGGGGGGG";
const MY_CALL = `call_${"F".repeat(22)}`;
const MINE = req();
const CARD = req({ id: `treq_${"U".repeat(22)}`, requester: OTHER as never, recipient: ME as never });
const NEXT = req({ id: `treq_${"V".repeat(22)}`, requester: THIRD as never, recipient: ME as never, createdAt: "2026-12-16T12:00:01.000Z" });
const CHOICE = { to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" } as const;
const call = (id: string, requestId: string, caller: string, callee: string) => ({
  call: { id, kind: "practice", requestId, caller, callee, language: "ur", state: "accepted",
    createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z" },
  acceptedByThisSession: true,
});
const THEIRS = call(CALL, CARD.id, OTHER, ME);
const MINE_CALL = call(MY_CALL, MINE.id, ME, FRIEND);

interface Sent { line: string; answer: ReturnType<typeof deferred<unknown>> }
let open: Sent[] = [];
afterEach(async () => {
  for (const { answer } of open) answer.reject(new ApiError("network", 0));
  open = [];
  await settle();
});

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const sent: Sent[] = [];
  const profiles: string[] = [];
  const send = (request: { method: string; path: string; body?: { action?: string } }): Promise<unknown> => {
    const answer = deferred<unknown>();
    const entry = { line: `${request.method} ${request.path}${request.body?.action === undefined ? "" : ` ${request.body.action}`}`, answer };
    sent.push(entry);
    open.push(entry);
    return answer.promise;
  };
  const getProfile = (id: string) => (profiles.push(id), Promise.resolve({ handle: "kite_runner" }));
  const scope = new SessionScope({ api: { send, getProfile } as never, bus, schedule: clock.setTimer });
  const controller = new CallController({
    api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: createPracticeCallApi(scope.api),
    selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  bus.subscribe((event) => controller.handleEvent(event));
  const practice = practiceRuntimeFor(scope, { selfId: ME as never, calls: { controller } as CallRuntime, now: clock.now, setTimer: clock.setTimer })!;
  const of = (line: string) => sent.filter((one) => one.line === line);
  const answer = async (line: string, value: unknown) => { of(line).at(-1)!.answer.resolve(value); await settle(); };
  const refuse = async (line: string, code: string, status: number) => { of(line).at(-1)!.answer.reject(new ApiError(code as never, status)); await settle(); };
  const event = async (type: string, request: object) => { bus.publish({ v: 1, eventId: "e", type, request } as unknown as BusEvent); await settle(); };
  return {
    clock, bus, media, sent, profiles, scope, controller, practice, of, answer, refuse,
    creates: `POST ${PATHS.talkRequests}`, lists: `GET ${PATHS.talkRequests}`, own: `GET ${PATHS.myPractice}`,
    accept: `POST ${PATHS.talkRequestAction(CARD.id)} accept`, myCall: `GET /v1/calls/${MY_CALL}`,
    carded: (request = CARD) => event("talk.request.received", request),
    updated: (request: object) => event("talk.request.updated", request),
    waiting: async () => { practice.ask(CHOICE as never); await answer(`POST ${PATHS.talkRequests}`, MINE); },
    card: () => practice.answer.snapshot().card?.id ?? null,
    ring: async () => { controller.handleEvent(ringing(incoming(clock)) as never); await settle(); },
    hangUp: async () => { controller.hangUp(controller.snapshot().gen, controller.snapshot().callId); await settle(); },
    closeScreen: async () => { controller.dismiss(controller.snapshot().gen); await settle(); },
  };
}

describe("P6b3b", () => {
  it("OPEN: my yes fails and my own accepted request connects: the asked side hears that the phone is busy", async () => {
    const t = world();
    await t.waiting();
    await t.carded();
    await t.carded(NEXT);
    t.practice.answer.yes(CARD.id);
    await t.updated({ ...MINE, status: "accepted", callId: MY_CALL });
    await t.refuse(t.accept, "not_available", 409);
    t.practice.answer.dismiss(CARD.id);
    await settle();
    expect([t.of(t.myCall).length, t.practice.snapshot().phase]).toEqual([1, "joining"]);
    expect(t.card()).toBeNull();
  });

  it("OPEN: the yes given on that card takes the phone while mine is being read: neither of the two calls is lost", async () => {
    const t = world();
    await t.waiting();
    await t.carded();
    await t.carded(NEXT);
    t.practice.answer.yes(CARD.id);
    await t.updated({ ...MINE, status: "accepted", callId: MY_CALL });
    await t.refuse(t.accept, "not_available", 409);
    t.practice.answer.dismiss(CARD.id);
    t.practice.answer.yes(NEXT.id);
    await settle();
    expect(t.of(`POST ${PATHS.talkRequestAction(NEXT.id)} accept`)).toHaveLength(0);
  });

  it("OPEN: the same with Cancel of my yes: the asked side hears it", async () => {
    const t = world();
    await t.waiting();
    await t.carded();
    await t.carded(NEXT);
    t.practice.answer.yes(CARD.id);
    await t.updated({ ...MINE, status: "accepted", callId: MY_CALL });
    t.practice.answer.cancel();
    await settle();
    expect([t.of(t.myCall).length, t.practice.snapshot().phase, t.card()]).toEqual([1, "joining", null]);
  });

  it("OPEN: I ask, the POST is slow, I say yes to a card: no refusal of my own request stands there after the call", async () => {
    const t = world();
    t.practice.ask(CHOICE as never);
    await t.carded();
    t.practice.answer.yes(CARD.id);
    await t.answer(t.accept, THEIRS);
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await settle();
    await t.refuse(t.creates, "conflict", 409); // the server: I am in a call
    await t.answer(t.lists, { items: [{ ...CARD, status: "accepted", callId: CALL }] });
    await t.hangUp();
    await t.closeScreen();
    expect(t.practice.snapshot()).toMatchObject({ phase: "none", refusal: null });
  });

  it("OPEN: crossing with a request I said Not now to: the tap on Ask gets an answer", async () => {
    const t = world();
    const theirs = { ...CARD, requester: FRIEND } as typeof CARD;
    await t.carded(theirs);
    t.practice.answer.notNow(CARD.id); // the decline stays without an answer
    t.practice.ask(CHOICE as never);
    await settle();
    await t.refuse(t.creates, "conflict", 409);
    await t.answer(t.lists, { items: [theirs] });
    await elapse(t.clock, 2_000);
    expect(t.card() !== null || t.practice.snapshot().phase !== "none").toBe(true);
  });

  it("a friend rings while I wait, I accept, my request is closed: nothing is said after the call", async () => {
    const t = world();
    await t.waiting();
    await t.ring();
    t.controller.accept(t.controller.snapshot().gen, t.controller.snapshot().callId);
    await settle();
    await t.updated({ ...MINE, status: "closed" });
    await t.hangUp();
    await t.closeScreen();
    expect(t.practice.snapshot().phase).toBe("none");
  });

  it("the same when the close comes under the ring, before I accept", async () => {
    const t = world();
    await t.waiting();
    await t.ring();
    await t.updated({ ...MINE, status: "closed" });
    t.controller.accept(t.controller.snapshot().gen, t.controller.snapshot().callId);
    await settle();
    await t.hangUp();
    await t.closeScreen();
    expect(t.practice.snapshot().phase).toBe("none");
  });

  it("a friend rings while my yes is out: the ring is not declined, and the call is ended once after 10 s", async () => {
    const t = world();
    await t.carded();
    t.practice.answer.yes(CARD.id);
    await t.ring();
    await t.answer(t.accept, THEIRS);
    await elapse(t.clock, 11_000);
    expect(t.controller.snapshot().phase).toBe("incomingRinging");
    expect(t.of(`POST /v1/calls/${CALL}/actions end`)).toHaveLength(1);
    expect(t.media.joins).toHaveLength(0);
  });

  it("the asker's join is out, then a friend rings: the ring is not declined, and my call is joined when it is free", async () => {
    const t = world();
    await t.waiting();
    await t.updated({ ...MINE, status: "accepted", callId: MY_CALL });
    await t.ring();
    await t.answer(t.myCall, MINE_CALL);
    expect([t.controller.snapshot().phase, t.card()]).toEqual(["incomingRinging", null]);
    await t.hangUp();
    await t.closeScreen();
    await elapse(t.clock, 2_000);
    expect(t.controller.snapshot()).toMatchObject({ phase: "joining", callId: MY_CALL });
  });

  it("after my own call the card is drawn again, only after Close", async () => {
    const t = world();
    await t.waiting();
    await t.updated({ ...MINE, status: "accepted", callId: MY_CALL });
    await t.carded();
    await t.answer(t.myCall, MINE_CALL);
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await settle();
    expect([t.practice.snapshot().phase, t.card()]).toEqual(["none", null]);
    await t.hangUp();
    expect(t.card()).toBeNull();
    await t.closeScreen();
    expect(t.card()).toBe(CARD.id);
    expect(t.profiles).toEqual([OTHER]);
  });

  it("Cancel of my own connecting call gives the phone back to the cards", async () => {
    const t = world();
    await t.waiting();
    await t.updated({ ...MINE, status: "accepted", callId: MY_CALL });
    await t.carded();
    await t.answer(t.myCall, MINE_CALL);
    expect(t.card()).toBeNull();
    t.practice.cancel();
    await settle();
    expect([t.card(), t.practice.snapshot().phase, t.controller.snapshot().overlay]).toEqual([CARD.id, "none", false]);
  });
});

describe("P6b2", () => {
  function own() {
    const reads: ReturnType<typeof deferred<OwnStateWord>>[] = [];
    const state = createOwnState(() => { reads.push(deferred<OwnStateWord>()); return reads.at(-1)!.promise; });
    return { reads, state };
  }

  it("OPEN: the start's read answers, the socket's read fails: the state is known", async () => {
    const t = own();
    t.state.read(); // at the start
    t.state.read(); // the socket opens a moment later
    t.reads[0]!.resolve("ready");
    t.reads[1]!.reject(new ApiError("network", 0));
    await settle();
    expect(t.state.get()).toBe("ready");
  });

  it("no profile is read at any end, of a request, a yes or a call", async () => {
    const t = world();
    await t.carded();
    t.practice.answer.yes(CARD.id);
    await t.answer(t.accept, THEIRS);
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await settle();
    const before = t.profiles.length;
    await t.hangUp();
    await t.closeScreen();
    t.practice.online();
    t.practice.foreground();
    await t.updated({ ...CARD, status: "closed" });
    expect([before, t.profiles.length]).toEqual([1, 1]);
  });

  it("nothing is known of the account after sign-out, and a late own state or name is dropped", async () => {
    const t = world();
    await t.answer(t.own, { state: "practice_off" });
    t.practice.online();
    const told: unknown[] = [];
    t.practice.own.subscribe((state) => told.push(state));
    void t.practice.finish();
    await t.answer(t.own, { state: "ready" });
    expect([t.practice.own.get(), told]).toEqual([null, [null]]);
    t.scope.close();
    expect([t.practice.own.get(), t.card(), t.practice.answer.snapshot().name, t.practice.snapshot().name]).toEqual([null, null, null, null]);
  });
});

describe("holes in the tests of the slices: right today, and a fault there leaves them green", () => {
  it("a Block tapped on this phone takes the card away at once, through the factory", async () => {
    const t = world();
    await t.carded();
    expect(t.card()).toBe(CARD.id);
    void t.controller.blockPeer(OTHER);
    expect(t.card()).toBeNull();
    await settle();
  });

  it("the scope closes without a sign-out (401): both sides and the own state are silent and empty", async () => {
    const t = world();
    await t.answer(t.own, { state: "ready" });
    await t.waiting();
    await t.carded();
    t.scope.close();
    const before = t.sent.length;
    expect([t.practice.snapshot().phase, t.card(), t.practice.own.get()]).toEqual(["none", null, null]);
    t.practice.online();
    t.practice.foreground();
    await t.carded(NEXT);
    await elapse(t.clock, 20_000);
    expect([t.sent.length - before, t.card()]).toEqual([0, null]);
  });

  it("a socket open reaches the asker too: my waiting request is read at once", async () => {
    const t = world();
    await t.waiting();
    const line = `GET ${PATHS.talkRequest(MINE.id)}`;
    const before = t.of(line).length;
    t.practice.online();
    await settle();
    expect(t.of(line).length - before).toBe(1);
  });

  it("the own state is gone when sign-out begins, not only at its end", async () => {
    const t = world();
    await t.answer(t.own, { state: "ready" });
    void t.practice.finish();
    expect(t.practice.own.get()).toBeNull();
  });

  it("a list the asker asked for before a request came does not remove that request", async () => {
    const t = world();
    t.practice.ask(CHOICE as never);
    await settle();
    await t.refuse(t.creates, "conflict", 409);
    await elapse(t.clock, 1_000);
    await t.carded();
    await elapse(t.clock, 1_000);
    await t.answer(t.lists, { items: [] });
    expect(t.card()).toBe(CARD.id);
  });

  it("two words about one request while its name is being read: one profile read", async () => {
    const t = world();
    t.bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request: CARD } as never);
    t.bus.publish({ v: 1, eventId: "e", type: "talk.request.updated", request: CARD } as never);
    await settle();
    expect(t.profiles).toEqual([OTHER]);
  });
});
