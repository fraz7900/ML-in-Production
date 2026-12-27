// T-041 S7 P6b3: the table "Meeting". The real factory, both runtimes and the call controller; a stand-in server and room.
import { PATHS } from "../src/api/endpoints";
import { ApiError } from "../src/api/errors";
import { createPracticeCallApi, type CallApi } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import type { CallRuntime } from "../src/calls/callRuntime";
import { EventBus, type BusEvent } from "../src/events/bus";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL, ID, req } from "../test-support/askHarness";
import { CONNECTED_STATE, elapse, FakeApi, FakeClock, FakeMedia, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));

const OTHER = "acct_EEEEEEEEEEEEEEEEEEEEEE";
/** My request to FRIEND, and the request of somebody else to me. */
const MINE = req();
const CARD = req({ id: `treq_${"U".repeat(22)}`, requester: OTHER, recipient: ME });
const CHOICE = { to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" } as const;
const ACCEPTED = {
  call: {
    id: CALL, kind: "practice", requestId: CARD.id, caller: OTHER, callee: ME, language: "ur", state: "accepted",
    createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
  },
  acceptedByThisSession: true,
};

interface Sent { line: string; signal?: AbortSignal | undefined; answer: ReturnType<typeof deferred<unknown>> }

let open: Sent[] = [];
/** The real request timers are cleared only by an answer. */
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
  const send = (request: { method: string; path: string; body?: { action?: string }; signal?: AbortSignal }): Promise<unknown> => {
    const answer = deferred<unknown>();
    const action = request.body?.action === undefined ? "" : ` ${request.body.action}`;
    const entry = { line: `${request.method} ${request.path}${action}`, signal: request.signal, answer };
    sent.push(entry);
    open.push(entry);
    return answer.promise;
  };
  const scope = new SessionScope({
    api: { send, getProfile: (id: string) => (profiles.push(id), Promise.resolve({ handle: "kite_runner" })) } as never,
    bus, schedule: clock.setTimer,
  });
  const controller = new CallController({
    api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: createPracticeCallApi(scope.api),
    selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  bus.subscribe((event) => controller.handleEvent(event));
  const practice = practiceRuntimeFor(scope, {
    selfId: ME, calls: { controller } as CallRuntime, now: clock.now, setTimer: clock.setTimer,
  })!;
  const of = (line: string) => sent.filter((call) => call.line === line);
  const creates = `POST ${PATHS.talkRequests}`;
  const lists = `GET ${PATHS.talkRequests}`;
  const own = `GET ${PATHS.myPractice}`;
  const accept = `POST ${PATHS.talkRequestAction(CARD.id)} accept`;
  const answer = async (line: string, value: unknown) => {
    of(line).at(-1)!.answer.resolve(value);
    await settle();
  };
  const refuse = async (line: string, error: ApiError) => {
    of(line).at(-1)!.answer.reject(error);
    await settle();
  };
  const publish = async (event: object) => {
    bus.publish({ v: 1, eventId: "evt", ...event } as unknown as BusEvent);
    await settle();
  };
  const card = () => practice.answer.snapshot().card?.id ?? null;
  /** A card of OTHER comes. */
  const carded = () => publish({ type: "talk.request.received", request: CARD });
  /** I ask FRIEND and wait. */
  const waiting = async () => {
    practice.ask(CHOICE);
    await answer(creates, MINE);
  };
  const ring = async () => {
    controller.handleEvent(ringing(incoming(clock)) as never);
    await settle();
  };
  const hangUp = async () => {
    controller.hangUp(controller.snapshot().gen, controller.snapshot().callId);
    await settle();
  };
  const closeScreen = async () => {
    controller.dismiss(controller.snapshot().gen);
    await settle();
  };
  const wordOf = () => practice.answer.snapshot().text;
  return {
    clock, media, sent, of, creates, lists, own, accept, answer, refuse, publish, card, carded, waiting, ring, hangUp,
    closeScreen, wordOf, practice, controller, scope, bus, profiles,
  };
}

describe("Meeting", () => {
  it("a friend rings while a card is up: the ring covers it, and a request the server ended is gone after it", async () => {
    const t = world();
    await t.carded();
    await t.ring();
    expect(t.card()).toBeNull();
    await t.publish({ type: "talk.request.updated", request: { ...CARD, status: "closed" } });
    await t.hangUp();
    await t.closeScreen();
    expect(t.card()).toBeNull();
  });

  it("a friend rings while I wait and I say no: the waiting goes on", async () => {
    const t = world();
    await t.waiting();
    await t.ring();
    await t.hangUp();
    await t.closeScreen();
    expect(t.practice.snapshot().phase).toBe("waiting");
  });

  it("my request accepted while a friend rings is not joined under the ring", async () => {
    const t = world();
    await t.waiting();
    await t.ring();
    await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "accepted", callId: CALL } });
    expect(t.of(`GET /v1/calls/${CALL}`)).toHaveLength(0);
  });

  it("a request during a call makes no card, not at the ended screen either; it comes after Close", async () => {
    const t = world();
    await t.ring();
    await t.carded();
    expect(t.card()).toBeNull();
    await t.hangUp();
    expect([t.controller.snapshot().overlay, t.card()]).toEqual([true, null]);
    await t.closeScreen();
    // Only a fresh read that says it is still open brings it (T-041 S7 P5a2).
    expect(t.card()).toBeNull();
    await t.answer(`GET ${PATHS.talkRequest(CARD.id)}`, CARD);
    expect(t.card()).toBe(CARD.id);
  });

  it("somebody's card while I wait: yes joins them, and my own request ends without a text", async () => {
    const t = world();
    await t.waiting();
    await t.carded();
    expect(t.card()).toBe(CARD.id);
    t.practice.answer.yes(CARD.id);
    await t.answer(t.accept, ACCEPTED);
    await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await settle();
    expect([t.controller.snapshot().peerId, t.practice.snapshot().phase]).toEqual([OTHER, "none"]);
  });

  it("that yes fails while my request still lives: the waiting goes on", async () => {
    const t = world();
    await t.waiting();
    await t.carded();
    t.practice.answer.yes(CARD.id);
    await t.refuse(t.accept, new ApiError("not_available", 409));
    expect([t.wordOf(), t.practice.snapshot().phase]).toEqual(["no_call", "waiting"]);
  });

  const MY_CALL = `call_${"F".repeat(22)}`;
  /** My yes is out when the word comes that my own request was accepted. */
  async function both() {
    const t = world();
    await t.waiting();
    await t.carded();
    t.practice.answer.yes(CARD.id);
    await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "accepted", callId: MY_CALL } });
    const mine = () => t.of(`GET /v1/calls/${MY_CALL}`).length;
    expect(mine()).toBe(0);
    return { ...t, mine };
  }

  it("my yes goes first when my own request is accepted too: theirs is joined, mine ends without a text", async () => {
    const t = await both();
    await t.answer(t.accept, ACCEPTED);
    expect(t.controller.snapshot()).toMatchObject({ phase: "joining", callId: CALL, peerId: OTHER });
    await elapse(t.clock, 10_000);
    expect([t.practice.snapshot().phase, t.mine()]).toEqual(["none", 0]);
  });

  it("and if that yes fails, my accepted request is joined", async () => {
    const t = await both();
    await t.refuse(t.accept, new ApiError("not_available", 409));
    expect(t.mine()).toBe(1);
  });

  it.each(["fails", "is cancelled"])("F-T-041-2415: when my yes %s while my accepted request waits, no other card comes", async (how) => {
    const t = await both();
    await t.publish({ type: "talk.request.received", request: { ...CARD, id: `treq_${"V".repeat(22)}` } });
    if (how === "fails") await t.refuse(t.accept, new ApiError("not_available", 409));
    else t.practice.answer.cancel();
    t.practice.answer.dismiss(CARD.id);
    await settle();
    expect([t.mine(), t.practice.snapshot().phase, t.card()]).toEqual([1, "joining", null]);
  });

  it("tells the asked side that the phone is busy while my own call connects", async () => {
    const t = world();
    await t.waiting();
    await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "accepted", callId: CALL } });
    expect(t.practice.snapshot().phase).toBe("joining");
    await t.carded();
    expect(t.card()).toBeNull();
  });

  it("two of my phones: the yes of the other one takes the card", async () => {
    const t = world();
    await t.carded();
    await t.publish({ type: "talk.request.updated", request: { ...CARD, status: "accepted", callId: CALL } });
    expect(t.card()).toBeNull();
  });

  it("two requests crossing: the 409 leads to the card", async () => {
    const t = world();
    t.practice.ask(CHOICE);
    await settle();
    await t.refuse(t.creates, new ApiError("conflict", 409));
    await t.answer(t.lists, { items: [{ ...CARD, requester: FRIEND }] });
    expect([t.practice.snapshot().phase, t.card()]).toEqual(["none", CARD.id]);
  });
});

describe("put together", () => {
  it("reads my own state at the start, at a socket open and after a refusal about it", async () => {
    const t = world();
    await t.answer(t.own, { state: "ready", requestsOn: true });
    const lists = t.of(t.lists).length;
    t.practice.online();
    expect([t.of(t.own).length, t.of(t.lists).length - lists]).toEqual([2, 1]);
    t.practice.ask(CHOICE);
    await settle();
    await t.refuse(t.creates, new ApiError("practice_off", 409));
    expect(t.of(t.own)).toHaveLength(3);
    await t.answer(t.own, { state: "practice_off", requestsOn: true });
    expect(t.practice.own.get()).toBe("practice_off");
    await t.carded();
    t.practice.answer.yes(CARD.id);
    await t.refuse(t.accept, new ApiError("email_not_confirmed", 409));
    expect(t.of(t.own)).toHaveLength(4);
  });

  it("a Block tapped on this phone takes the card away at once", async () => {
    const t = world();
    await t.carded();
    void t.controller.blockPeer(OTHER);
    expect(t.card()).toBeNull();
    await settle();
  });

  it("closed without a sign-out (401): both sides and the own state are empty, and nothing more is sent", async () => {
    const t = world();
    await t.answer(t.own, { state: "ready", requestsOn: true });
    await t.waiting();
    await t.carded();
    t.scope.close();
    const before = t.sent.length;
    expect([t.practice.snapshot().phase, t.card(), t.practice.own.get()]).toEqual(["none", null, null]);
    t.practice.online();
    t.practice.foreground();
    await t.publish({ type: "talk.request.received", request: { ...CARD, id: `treq_${"V".repeat(22)}` } });
    await elapse(t.clock, 20_000);
    expect([t.sent.length - before, t.card()]).toEqual([0, null]);
  });

  it("forgets my own state when sign-out begins", async () => {
    const t = world();
    await t.answer(t.own, { state: "ready", requestsOn: true });
    void t.practice.finish();
    expect(t.practice.own.get()).toBeNull();
  });

  it("reads my waiting request at a socket open", async () => {
    const t = world();
    await t.waiting();
    const line = `GET ${PATHS.talkRequest(ID)}`;
    const before = t.of(line).length;
    t.practice.online();
    await settle();
    expect(t.of(line).length - before).toBe(1);
  });

  it("keeps a request that came after the asker's list was asked for", async () => {
    const t = world();
    t.practice.ask(CHOICE);
    await settle();
    await t.refuse(t.creates, new ApiError("conflict", 409));
    await elapse(t.clock, 1_000);
    await t.carded();
    await elapse(t.clock, 1_000);
    await t.answer(t.lists, { items: [] });
    expect(t.card()).toBe(CARD.id);
  });

  it("breaks off the accept itself at its limit", async () => {
    const t = world();
    await t.carded();
    t.practice.answer.yes(CARD.id);
    await elapse(t.clock, 10_000);
    expect(t.of(t.accept)[0]!.signal!.aborted).toBe(true);
  });

  it("reads one profile for two words about one request", async () => {
    const t = world();
    for (const type of ["talk.request.received", "talk.request.updated"]) {
      t.bus.publish({ v: 1, eventId: "evt", type, request: CARD } as unknown as BusEvent);
    }
    await settle();
    expect(t.profiles).toEqual([OTHER]);
  });

  it("joins with the name read for the card", async () => {
    const t = world();
    await t.carded();
    t.practice.answer.yes(CARD.id);
    await t.answer(t.accept, ACCEPTED);
    expect(t.controller.snapshot()).toMatchObject({ practice: { peerName: "kite_runner" } });
  });

  it("reads both sides again at the foreground", async () => {
    const t = world();
    await t.waiting();
    const before = t.of(t.lists).length;
    const reads = t.of(`GET ${PATHS.talkRequest(ID)}`).length;
    t.practice.foreground();
    await settle();
    expect([t.of(t.lists).length - before, t.of(`GET ${PATHS.talkRequest(ID)}`).length - reads]).toEqual([1, 1]);
  });

  it("sign-out cancels my request, declines no card and shows nothing", async () => {
    const t = world();
    await t.waiting();
    await t.carded();
    void t.practice.finish();
    await settle();
    const posts = t.sent.filter((call) => call.line.startsWith("POST ")).map((call) => call.line);
    expect([posts.slice(1), t.card()]).toEqual([[`POST ${PATHS.talkRequestAction(ID)} cancel`], null]);
  });
});
