// Review of T-041 S7 P10a: the real question, the real card model and the real asked side, with a phone that answers by hand.
// A name that begins with OPEN is a case that the code at 1cb09e69 does not hold.
import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import type { PracticeCallApi } from "../../../projects/yaarian/apps/mobile/src/calls/callApi";
import { EventBus, type BusEvent } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { createAnswerRuntime } from "../../../projects/yaarian/apps/mobile/src/practice/AnswerRuntime";
import { createMicrophone } from "../../../projects/yaarian/apps/mobile/src/practice/microphone";
import type { PracticeApi } from "../../../projects/yaarian/apps/mobile/src/practice/practiceApi";
import { createAsking } from "../../../projects/yaarian/apps/mobile/src/viewmodel/practiceAsk";
import { createPracticeCard } from "../../../projects/yaarian/apps/mobile/src/viewmodel/practiceCard";
import { req } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { elapse, FakeClock, settle } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";

const A = req({ requester: FRIEND, recipient: ME });
const B = { ...A, id: `treq_${"U".repeat(22)}`, createdAt: "2026-12-16T12:00:01.000Z", expiresAt: "2026-12-16T12:01:01.000Z" } as typeof A;
type Word = "granted" | "denied";

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const status = new Map<string, string>([[A.id, "none"], [B.id, "none"]]);
  const accepts: string[] = [];
  const as = (r: typeof A) => ({ ...r, status: status.get(r.id)! }) as typeof A;
  const api = {
    list: () => Promise.resolve([A, B].map(as).filter((r) => r.status === "pending")),
    one: (id: string) => Promise.resolve(as(id === A.id ? A : B)),
    act: (id: string) => (status.set(id, "closed"), Promise.resolve(as(id === A.id ? A : B))),
  } as unknown as PracticeApi;
  const calls = {
    accept: (id: string) => (accepts.push(id === A.id ? "A" : "B"), Promise.reject(new ApiError("not_found", 404))),
    get: () => new Promise(() => undefined), end: () => Promise.resolve(),
  } as unknown as PracticeCallApi;
  const runtime = createAnswerRuntime({
    api, calls, bus, selfId: ME, now: clock.now, setTimer: clock.setTimer,
    joiner: { join: () => undefined, busy: () => undefined, stop: () => null, close: () => undefined },
    readProfile: () => Promise.resolve({ handle: "x" }), subscribeBlocks: () => () => undefined,
  });
  const phone = { background: false, allowed: false, answers: [] as ((word: Word) => void)[], questions: 0 };
  const microphone = createMicrophone({
    // As Android: known, it answers at once; else the question goes up and somebody answers it, or nobody ever does.
    request: () => (phone.allowed ? Promise.resolve<Word>("granted") : new Promise<Word>((done) => { phone.questions += 1; phone.answers.push(done); })),
    inBackground: () => phone.background, setTimer: clock.setTimer,
  });
  const model = createPracticeCard({ ...runtime, microphone }, clock.setTimer);
  const stop = model.start();
  const come = async (r: typeof A) => {
    status.set(r.id, "pending");
    bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request: r } as unknown as BusEvent);
    await settle();
  };
  return { clock, status, accepts, runtime, phone, microphone, model, stop, come };
}

it("the answer comes in the first second after another card has come: nothing goes out, and that card can be answered", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await t.come(B);
  await elapse(t.clock, 1_000);
  t.model.yes(A.id);
  t.runtime.notNow(A.id);
  expect(t.model.get()).toMatchObject({ kind: "card", requestId: B.id });
  t.phone.answers[0]!("granted");
  await settle();
  expect(t.accepts).toEqual([]);
  t.phone.allowed = true;
  t.model.yes(B.id); // the first second
  await settle();
  expect(t.accepts).toEqual([]);
  await elapse(t.clock, 1_000);
  t.model.yes(B.id);
  await settle();
  expect(t.accepts).toEqual(["B"]);
});

it("Android: back from the question after the card's length: the app comes to the front first, then the answer; no yes", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await elapse(t.clock, 5_000);
  t.model.yes(A.id);
  t.clock.skip(70_000); // timers stand still under the question
  t.status.set(A.id, "closed"); // the event is lost
  t.runtime.foreground();
  t.phone.answers[0]!("granted");
  await settle();
  expect([t.accepts, t.model.get().kind]).toEqual([[], "none"]);
});

it("Android: back from the question within the length: the yes goes out", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await elapse(t.clock, 5_000);
  t.model.yes(A.id);
  t.clock.skip(20_000);
  t.runtime.foreground();
  t.phone.answers[0]!("granted");
  await settle();
  expect(t.accepts).toEqual(["A"]);
});

it("Not now while the question is up: the card goes, the permission sends nothing", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await elapse(t.clock, 1_000);
  t.model.yes(A.id);
  t.model.notNow(A.id);
  t.phone.answers[0]!("granted");
  await settle();
  expect(t.accepts).toEqual([]);
});

it("sign-out while the question is up: nothing goes out, nothing is shown", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await elapse(t.clock, 1_000);
  t.model.yes(A.id);
  void t.runtime.finish();
  t.phone.answers[0]!("granted");
  await settle();
  expect([t.accepts, t.model.get().kind]).toEqual([[], "none"]);
});

it("OPEN: the phone never answered one question; the microphone is allowed in the settings: the next ask goes at once", async () => {
  const t = world();
  const ask = jest.fn(() => true);
  const asking = createAsking({ ask, microphone: t.microphone });
  const choice = { to: FRIEND, name: "x", language: "ur", promptId: "practice_short" } as never;
  const words: string[] = [];
  void asking.tap(choice).then((word) => words.push(word));
  await elapse(t.clock, 60_000); // the answer is lost
  expect(words).toEqual(["denied"]);
  t.phone.allowed = true; // the person follows the sentence
  let waited = 0;
  for (let i = 0; i < 3; i += 1) {
    void asking.tap(choice).then((word) => words.push(word));
    for (let turns = 0; turns < 5; turns += 1) await settle();
    while (words.length < i + 2 && waited < 400) { await elapse(t.clock, 1_000); waited += 1; }
  }
  process.stdout.write(`three taps after allowing it: ${JSON.stringify(words.slice(1))}, waited ${waited} s, asks sent ${ask.mock.calls.length}\n`);
  expect([words[1], waited]).toEqual(["sent", 0]);
});

it("OPEN: the same on the card: a question without an answer for the last card, the next card's Yes does nothing", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await elapse(t.clock, 1_000);
  t.model.yes(A.id); // the answer is lost
  await elapse(t.clock, 61_000); // the limit has passed
  t.phone.allowed = true;
  t.model.notNow(A.id);
  await t.come(B);
  await elapse(t.clock, 1_000);
  t.model.yes(B.id);
  await elapse(t.clock, 30_000);
  process.stdout.write(`yes to B sent: ${JSON.stringify(t.accepts)}, card says: ${JSON.stringify(t.model.get())}\n`);
  expect(t.accepts).toEqual(["B"]);
});
