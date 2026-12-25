import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "../../../projects/yaarian/apps/mobile/src/practice/answerMachine";
// T-041 S7 P4c: the factory. The real scope, API builders, joiner, runtime and call controller; a stand-in server and room.
import { AppState } from "react-native";

import { PATHS } from "../../../projects/yaarian/apps/mobile/src/api/endpoints";
import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { createPracticeCallApi, type CallApi } from "../../../projects/yaarian/apps/mobile/src/calls/callApi";
import { CallController } from "../../../projects/yaarian/apps/mobile/src/calls/CallController";
import type { CallRuntime } from "../../../projects/yaarian/apps/mobile/src/calls/callRuntime";
import { EventBus } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { practiceRuntimeFor } from "../../../projects/yaarian/apps/mobile/src/practice/practiceScope";
import { SessionScope } from "../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { createPracticeCard } from "../../../projects/yaarian/apps/mobile/src/viewmodel/practiceCard";
import { CALL, req, yes } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { CONNECTED_STATE, elapse, FakeApi, FakeClock, FakeMedia, incoming, ringing, settle } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";

const mockSwitch = { on: true };
jest.mock("../../../projects/yaarian/apps/mobile/src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../../../projects/yaarian/apps/mobile/src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => mockSwitch.on }),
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
  const posts = { conflict: false };
  /** What a read of the list brings; without it the read hangs like the rest. */
  const lists: { open: unknown[] | null } = { open: null };
  const send = jest.fn((request: { method: string; path: string }): Promise<unknown> => {
    const line = `${request.method} ${request.path}`;
    sent.push(line);
    if (line === `POST ${PATHS.talkRequests}`) {
      return posts.conflict ? Promise.reject(new ApiError("conflict", 409)) : Promise.resolve(req());
    }
    if (line === `GET /v1/calls/${CALL}`) return Promise.resolve(VIEW);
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
  return { clock, bus, media, sent, posts, lists, send, scope, controller, calls, make, ends, made, requestMicrophone };
}


// ---- Round 1 of P6d (f185764e): the real factory, a stand-in server. A name with OPEN: what I expect and the code does not hold.
const THEIRS = req({ id: `treq_${"U".repeat(22)}`, requester: FRIEND, recipient: ME });
const OTHERS = req({ id: `treq_${"V".repeat(22)}`, requester: "acct_EEEEEEEEEEEEEEEEEEEEEE" as never, recipient: ME });
const event = (type: string, request: object) => ({ v: 1, eventId: "evt", type, request }) as never;

async function putAway() {
  const t = world();
  const runtime = t.make()!;
  const model = createPracticeCard(runtime.answer, t.clock.setTimer);
  const spoken: (string | null)[] = [];
  let number = 0;
  const hear = () => { const view = model.get(); if (view.spokenNumber !== number) { number = view.spokenNumber; spoken.push(view.spoken); } };
  model.start();
  model.subscribe(hear);
  hear();
  t.bus.publish(event("talk.request.received", THEIRS));
  await elapse(t.clock, 10_000);
  hear();
  model.notNow(THEIRS.id);
  await settle();
  expect(runtime.answer.snapshot().card).toBeNull();
  t.lists.open = [THEIRS];
  const askThem = async () => { t.posts.conflict = true; expect(runtime.ask(CHOICE)).toBe(true); await elapse(t.clock, 10); };
  const shown = () => runtime.answer.snapshot().card?.id ?? null;
  return { ...t, runtime, model, spoken, askThem, shown };
}

it("the card comes back, once; put away again it stays away from lists, events, socket and foreground", async () => {
  const t = await putAway();
  await t.askThem();
  expect(t.shown()).toBe(THEIRS.id);
  await elapse(t.clock, 1_500);
  t.model.notNow(THEIRS.id);
  await settle();
  expect(t.shown()).toBeNull();
  t.runtime.online();
  t.runtime.foreground();
  t.bus.publish(event("talk.request.received", THEIRS));
  await elapse(t.clock, 2_000);
  expect(t.shown()).toBeNull();
});

it("asking somebody else whose 409 list also holds the put-away request does not bring it back", async () => {
  const t = await putAway();
  t.posts.conflict = true;
  t.runtime.ask({ ...CHOICE, to: "acct_EEEEEEEEEEEEEEEEEEEEEE" as never });
  await elapse(t.clock, 50);
  expect(t.shown()).toBeNull();
});

it("a block before my ask, and a block after the card came back, keep it away", async () => {
  const t = await putAway();
  t.bus.publish({ v: 1, eventId: "evt", type: "block.applied", accountId: FRIEND } as never);
  await t.askThem();
  expect(t.shown()).toBeNull();
  const u = await putAway();
  await u.askThem();
  expect(u.shown()).toBe(THEIRS.id);
  u.bus.publish({ v: 1, eventId: "evt", type: "block.applied", accountId: FRIEND } as never);
  await u.askThem();
  await elapse(u.clock, 100);
  expect(u.shown()).toBeNull();
});

it("behind another card it waits, and comes when that one is gone", async () => {
  const t = await putAway();
  t.bus.publish(event("talk.request.received", OTHERS));
  await elapse(t.clock, 10_000);
  t.lists.open = [THEIRS, OTHERS];
  await t.askThem();
  expect([t.shown(), t.runtime.answer.snapshot().more]).toEqual([OTHERS.id, 1]);
  await elapse(t.clock, 1_500);
  t.model.notNow(OTHERS.id);
  await settle();
  expect(t.shown()).toBe(THEIRS.id);
});

it("after signing out nothing comes back", async () => {
  const t = await putAway();
  t.posts.conflict = true;
  t.runtime.ask(CHOICE);
  t.scope.close();
  await elapse(t.clock, 50);
  expect(t.shown()).toBeNull();
});

it("OPEN: the card that comes back is told to a screen reader", async () => {
  const t = await putAway();
  const before = t.spoken.length;
  await t.askThem();
  expect(t.shown()).toBe(THEIRS.id);
  expect(t.spoken.slice(before).filter((text) => text !== null)).toEqual([expect.stringContaining("asks for a practice call")]);
});

const machine = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
const start = (): Step => ({ state: ANSWER_IDLE(ME), effects: [] });

it("OPEN: a put-away request that ended meanwhile is not drawn from the older list (a final word stays)", () => {
  const ended = { ...THEIRS, status: "closed" as const };
  const step = machine(start(), { type: "event", request: THEIRS, now: 0 }, { type: "notNow", requestId: THEIRS.id, now: 10 },
    { type: "event", request: ended, now: 15 }, { type: "askedAgain", request: THEIRS, now: 20 });
  expect(card(step.state)?.request.id ?? null).toBeNull();
});

it("OPEN: 'You can't accept while you are in another call' is not on the card that comes back", () => {
  const known = machine(start(), { type: "event", request: THEIRS, now: 0 });
  const inCall: Step = { ...known, state: { ...known.state, yes: { ...known.state.yes, inCall: THEIRS.id } } }; // what a 409 with that word leaves
  const step = machine(inCall, { type: "notNow", requestId: THEIRS.id, now: 10 }, { type: "askedAgain", request: THEIRS, now: 20_000 });
  expect(card(step.state)).toMatchObject({ request: { id: THEIRS.id }, inCall: false });
});
