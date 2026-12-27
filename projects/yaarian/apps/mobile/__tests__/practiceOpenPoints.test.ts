// T-041 S7 P10d: a microphone question that is never answered (F-T-041-2561), and the cards that a taken yes has closed
// (F-T-041-2575).
import { ANSWER_IDLE, card, next, type AnswerInput, type AnswerState } from "../src/practice/answerMachine";
import { createMicrophone, MICROPHONE_BACK_MS, MICROPHONE_WAIT_MS } from "../src/practice/microphone";
import { createAnswerRuntime } from "../src/practice/AnswerRuntime";
import { EventBus } from "../src/events/bus";
import { req } from "../test-support/askHarness";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";

type Word = "granted" | "denied";

/** A phone whose first question gets no answer, ever; later ones are known. */
function lostOnce() {
  const clock = new FakeClock();
  const request = jest.fn((): Promise<Word> => (request.mock.calls.length === 1 ? new Promise(() => undefined) : Promise.resolve("granted")));
  const microphone = createMicrophone({ request, inBackground: () => false, setTimer: clock.setTimer });
  const tap = () => {
    const answers: boolean[] = [];
    void microphone().then((allowed) => answers.push(allowed));
    return answers;
  };
  return { clock, request, tap };
}

describe("F-T-041-2561: a question that is never answered holds up nothing", () => {
  it("after its 60 s the next tap looks at the permission anew", async () => {
    const t = lostOnce();
    const first = t.tap();
    await elapse(t.clock, MICROPHONE_WAIT_MS);
    const second = t.tap();
    await settle();
    expect([first, second, t.request.mock.calls.length]).toEqual([[false], [true], 2]);
  });
});

const A = req({ requester: FRIEND, recipient: ME });
const B = {
  ...A, id: `treq_${"U".repeat(22)}`, requester: `acct_${"C".repeat(22)}`, createdAt: "2026-12-16T12:00:01.000Z",
  expiresAt: "2026-12-16T12:01:01.000Z",
} as typeof A;
const view = { call: { id: `call_${"C".repeat(22)}`, state: "accepted" }, acceptedByThisSession: true } as never;
const drive = (inputs: readonly AnswerInput[]): AnswerState =>
  inputs.reduce((state, input) => next(state, input).state, ANSWER_IDLE(ME));

describe("F-T-041-2575: after a yes that the server took, the others are read before one is drawn", () => {
  it("also when no call follows and the event about them is lost", () => {
    const state = drive([
      { type: "event", request: A, now: 0 }, { type: "event", request: B, now: 10 },
      { type: "yes", requestId: A.id, now: 1_500 }, { type: "accepted", requestId: A.id, view, now: 2_000 },
      { type: "joinOver", requestId: A.id, silent: true, now: 12_000 },
    ]);
    expect(card(state)).toBeNull();
  });

  const taken: readonly AnswerInput[] = [
    { type: "event", request: A, now: 0 }, { type: "event", request: B, now: 10 },
    { type: "yes", requestId: A.id, now: 1_500 }, { type: "accepted", requestId: A.id, view, now: 2_000 },
  ];
  const after = (from: readonly AnswerInput[], last: AnswerInput) => next(drive(from), last);
  const readsOfB = (step: ReturnType<typeof next>) =>
    step.effects.filter((effect) => effect.type === "readCard" && effect.requestId === B.id).length;
  const read = (now: number): AnswerInput => ({ type: "cardRead", request: B, now });

  it("draws the next one once a read has found it open", () => {
    const state = drive([...taken, { type: "joinOver", requestId: A.id, silent: true, now: 12_000 }, read(12_001)]);
    expect(card(state)?.request.id).toBe(B.id);
  });

  it("also when another phone of mine took the yes", () => {
    const step = after([{ type: "event", request: A, now: 0 }, { type: "event", request: B, now: 10 }],
      { type: "event", request: { ...A, status: "accepted" }, now: 2_000 });
    expect([card(step.state), readsOfB(step)]).toEqual([null, 1]);
  });

  it("also when the yes was taken and I had already cancelled it", () => {
    const step = after([...taken.slice(0, 3), { type: "cancel", requestId: A.id, now: 1_600 }],
      { type: "accepted", requestId: A.id, view, now: 2_000 });
    expect([card(step.state), readsOfB(step)]).toEqual([null, 1]);
  });

  it("a yes to my own request is not one of these: the card up stays", () => {
    const mine = { ...A, id: `treq_${"M".repeat(22)}`, requester: ME, recipient: FRIEND, status: "accepted" } as typeof A;
    const step = after([{ type: "event", request: B, now: 10 }], { type: "event", request: mine, now: 2_000 });
    expect([card(step.state)?.request.id, readsOfB(step)]).toEqual([B.id, 0]);
  });

  it("after a call that did connect, the next card is drawn at once", () => {
    const step = after(taken, { type: "joined", requestId: A.id, now: 3_000 });
    expect([card(step.state)?.request.id, readsOfB(step)]).toEqual([B.id, 0]);
  });
});

describe("F-T-041-2561: the app at the front again", () => {
  it("fails nobody at once, and both callers of a lost question are told no after the grace", async () => {
    const clock = new FakeClock();
    const microphone = createMicrophone({
      request: () => new Promise<Word>(() => undefined), inBackground: () => false, setTimer: clock.setTimer,
    });
    const answers: boolean[] = [];
    void microphone().then((allowed) => answers.push(allowed));
    void microphone().then((allowed) => answers.push(allowed));
    microphone.front();
    await settle();
    expect(answers).toEqual([]);
    await elapse(clock, MICROPHONE_BACK_MS);
    expect([answers, clock.pendingTimers()]).toEqual([[false, false], 0]);
  });
});

// Where P10d meets P10c: the yes is taken and no call follows while the panel lies over the next card.
it("a card under the panel that a taken yes may have closed is read before it is drawn after Close", async () => {
  const clock = new FakeClock();
  let take: (reply: unknown) => void = () => undefined;
  let found: (request: typeof A) => void = () => undefined;
  const one = jest.fn((id: string) => new Promise<typeof A>((resolve) => void (id === B.id && (found = resolve))));
  const runtime = createAnswerRuntime({
    api: { list: () => Promise.resolve([A, B]), one, act: () => new Promise(() => undefined) } as never,
    calls: {
      accept: () => new Promise((resolve) => void (take = resolve)),
      get: () => new Promise(() => undefined),
      end: () => Promise.resolve(),
    } as never,
    bus: new EventBus(), selfId: ME, now: clock.now, setTimer: clock.setTimer,
    joiner: { join: () => undefined, busy: () => undefined, stop: () => null, close: () => undefined },
    readProfile: () => Promise.resolve({ handle: "x" }) as never,
    subscribeBlocks: () => () => undefined,
  });
  await settle();
  await elapse(clock, 1_500);
  runtime.yes(A.id);
  runtime.cancel();
  expect(runtime.snapshot().card?.id).toBe(B.id);
  runtime.covered(true); // the panel
  take({ call: { ...(view as { call: object }).call, requestId: A.id, caller: A.requester, callee: ME }, acceptedByThisSession: true });
  await settle();
  runtime.covered(false); // Close
  expect([runtime.snapshot().card, one.mock.calls.filter(([id]) => id === B.id).length]).toEqual([null, 1]);
  found(B);
  await settle();
  expect(runtime.snapshot().card?.id).toBe(B.id);
  runtime.close();
});
