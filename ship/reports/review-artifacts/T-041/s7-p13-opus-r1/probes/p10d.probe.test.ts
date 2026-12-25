// Review of T-041 S7 P10d. A name that begins with OPEN is a case that the code at 1495165e does not hold.
import { ANSWER_IDLE, card, next, type AnswerEffect, type AnswerInput, type AnswerState } from "../../../projects/yaarian/apps/mobile/src/practice/answerMachine";
import type { AnswerDoor } from "../../../projects/yaarian/apps/mobile/src/practice/meeting";
import { createMicrophone } from "../../../projects/yaarian/apps/mobile/src/practice/microphone";
import { createPracticeCard } from "../../../projects/yaarian/apps/mobile/src/viewmodel/practiceCard";
import { MICROPHONE_TEXT, NOT_NOW_BUTTON, YES_BUTTON } from "../../../projects/yaarian/apps/mobile/src/viewmodel/practiceTexts";
import { req } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { elapse, FakeClock, settle } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Word = "granted" | "denied";
const A = req({ requester: FRIEND, recipient: ME });
const B = { ...A, id: `treq_${"U".repeat(22)}`, requester: `acct_${"C".repeat(22)}`, createdAt: "2026-12-16T12:00:01.000Z", expiresAt: "2026-12-16T12:01:01.000Z" } as typeof A;
const view = { call: { id: `call_${"C".repeat(22)}`, state: "accepted" }, acceptedByThisSession: true } as never;

function drive(inputs: readonly AnswerInput[], from: AnswerState = ANSWER_IDLE(ME)) {
  return inputs.reduce<{ state: AnswerState; last: readonly AnswerEffect[]; reads: number }>((all, input) => {
    const step = next(all.state, input);
    return { state: step.state, last: step.effects, reads: all.reads + step.effects.filter((e) => e.type === "readCard").length };
  }, { state: from, last: [], reads: 0 });
}
const shown = (s: AnswerState) => card(s)?.request.id ?? null;
const start: AnswerInput[] = [{ type: "event", request: A, now: 0 }, { type: "event", request: B, now: 10 }, { type: "yes", requestId: A.id, now: 1_500 }];
const taken: AnswerInput[] = [...start, { type: "accepted", requestId: A.id, view, now: 2_000 }];

describe("the phone's question", () => {
  function phone() {
    const clock = new FakeClock();
    const out: ((word: Word) => void)[] = [];
    const known = { allowed: false };
    const microphone = createMicrophone({
      request: () => (known.allowed ? Promise.resolve<Word>("granted") : new Promise<Word>((done) => out.push(done))),
      inBackground: () => false, setTimer: clock.setTimer,
    });
    const tap = () => { const got: boolean[] = []; void microphone().then((x) => got.push(x)); return got; };
    return { clock, out, known, microphone, tap };
  }

  it("Android's order: ten seconds of thought, the front first, then the answer: it counts", async () => {
    const t = phone();
    const got = t.tap();
    await elapse(t.clock, 10_000);
    t.microphone.front();
    t.out[0]!("granted");
    await settle();
    expect([got, t.clock.pendingTimers()]).toEqual([[true], 0]);
  });

  it("no word of the front at all while the question is up (iOS says inactive): ten seconds of thought, it counts", async () => {
    const t = phone();
    const got = t.tap();
    await elapse(t.clock, 10_000);
    t.out[0]!("granted");
    await settle();
    expect(got).toEqual([true]);
  });

  it("the named limit: the front is told while the question is still up: no after 2 s; after Allow the next tap goes at once", async () => {
    const t = phone();
    const got = t.tap();
    t.microphone.front();
    await elapse(t.clock, 10_000);
    t.known.allowed = true;
    t.out[0]!("granted");
    const again = t.tap();
    await settle();
    expect([got, again]).toEqual([[false], [true]]);
  });

  it("the front told many times leaves one timer for each who waits, and none after", async () => {
    const t = phone();
    t.tap(); t.tap();
    for (let i = 0; i < 20; i += 1) t.microphone.front();
    expect(t.clock.pendingTimers()).toBe(4);
    await elapse(t.clock, 2_000);
    t.microphone.front();
    expect(t.clock.pendingTimers()).toBe(0);
  });
});

describe("the others after a taken yes that led to no call", () => {
  const over: AnswerInput = { type: "joinOver", requestId: A.id, silent: true, now: 12_000 };
  const failed = (now: number): AnswerInput => ({ type: "cardFailed", requestId: B.id, failure: { kind: "no_answer" } as never, now });
  const tick = (now: number): AnswerInput => ({ type: "timer", timer: "card", requestId: B.id, now });

  it("a living one is not lost when reads fail: again after 10 s, drawn at the first good word, also from a list", () => {
    const one = drive([...taken, over, failed(12_500)]);
    expect([shown(one.state), one.last]).toEqual([null, [{ type: "setTimer", timer: "card", requestId: B.id, delayMs: 10_000 }]]);
    expect(shown(drive([tick(22_500), { type: "cardRead", request: B, now: 22_600 }], one.state).state)).toBe(B.id);
    expect(shown(drive([{ type: "list", requests: [B], startedAt: 13_000, now: 13_100 }], one.state).state)).toBe(B.id);
  });

  it("each is read once, however many words say that the yes was taken before", () => {
    const words = drive([...start, { type: "event", request: { ...A, status: "accepted" } as typeof A, now: 1_900 }, ...taken.slice(3), over]);
    expect([shown(words.state), words.reads]).toEqual([null, 1]);
  });

  it("the word about A comes late, B is already drawn: B goes until one read, and comes back drawn anew", () => {
    const drawn = drive([...taken, over, { type: "cardRead", request: B, now: 12_100 }]);
    expect(shown(drawn.state)).toBe(B.id);
    const late = drive([{ type: "event", request: { ...A, status: "accepted" } as typeof A, now: 14_000 }], drawn.state);
    expect([shown(late.state), late.reads]).toEqual([null, 1]);
    expect(shown(drive([{ type: "cardRead", request: B, now: 14_200 }], late.state).state)).toBe(B.id);
  });

  it.each<[string, AnswerInput[]]>([
    ["cancel while connecting", [...taken, { type: "cancel", requestId: A.id, now: 3_000 }]],
    ["a block while connecting", [...taken, { type: "blocked", accountId: FRIEND, now: 3_000 }]],
    ["the 25 s net, closed", [...taken, { type: "timer", timer: "net", requestId: A.id, now: 27_000 }, { type: "close", requestId: A.id, now: 28_000 }]],
    ["accepted but already over, closed", [...start, { type: "accepted", requestId: A.id, view: { call: { id: "x", state: "ended" } } as never, now: 2_000 }, { type: "close", requestId: A.id, now: 3_000 }]],
    ["the read after a 409 says accepted, closed", [...start, { type: "failed", of: "accept", requestId: A.id, failure: { kind: "conflict" }, now: 2_000 }, { type: "read", request: { ...A, status: "accepted" } as typeof A, now: 2_200 }, { type: "close", requestId: A.id, now: 3_000 }]],
  ])("%s: B is read before it is drawn", (_, inputs) => {
    const end = drive(inputs);
    expect([shown(end.state), end.reads]).toEqual([null, 1]);
  });

  it("with three: the third is read too before it is drawn, after the second has gone", () => {
    const C = { ...B, id: `treq_${"V".repeat(22)}`, createdAt: "2026-12-16T12:00:02.000Z", expiresAt: "2026-12-16T12:01:02.000Z" } as typeof A;
    const end = drive([start[0]!, start[1]!, { type: "event", request: C, now: 20 }, ...taken.slice(2), over,
      { type: "cardRead", request: { ...B, status: "closed" } as typeof B, now: 12_100 }]);
    expect([shown(end.state), end.last]).toEqual([null, [{ type: "readCard", requestId: C.id }]]);
  });

  it("a read of B that left before the word about A is not enough: one more", () => {
    const end = drive([start[1]!, { type: "timer", timer: "card", requestId: B.id, now: 1_000 },
      { type: "event", request: { ...A, status: "accepted" } as typeof A, now: 1_200 }, { type: "cardRead", request: B, now: 1_300 }]);
    expect([shown(end.state), end.last]).toEqual([null, [{ type: "readCard", requestId: B.id }]]);
  });

  it("a yes the server refused closes nothing: B is drawn at once", () => {
    const end = drive([...start, { type: "failed", of: "accept", requestId: A.id, failure: { kind: "not_found" }, now: 2_000 }, { type: "close", requestId: A.id, now: 3_000 }]);
    expect([shown(end.state), end.reads]).toEqual([B.id, 0]);
  });
});

describe("the sentence about the microphone and the answers", () => {
  it("OPEN: in the file the sentence stands above the answers, so its coming moves them (positions: layout.cpp)", () => {
    const source = readFileSync(join(__dirname, "../../../projects/yaarian/apps/mobile/src/ui/PracticeCard.tsx"), "utf8");
    const at = (what: string) => source.indexOf(what);
    expect(at("<Text>{view.noMicrophone}</Text>")).toBeGreaterThan(at("label={NOT_NOW_BUTTON}"));
  });

  it("right after a refusal the answers are held for a second, but 'Report or block', now where Yes was, is not", async () => {
    const clock = new FakeClock();
    const yes = jest.fn();
    const door = {
      snapshot: () => ({ card: B, name: "x", more: 0, inCall: false, connecting: false, text: null, answering: null }),
      subscribe: () => () => undefined, microphone: () => Promise.resolve(false), yes, notNow: jest.fn(),
    } as unknown as AnswerDoor;
    const model = createPracticeCard(door, clock.setTimer);
    model.start();
    clock.advance(1_000);
    model.yes(B.id);
    await settle();
    expect(model.get()).toMatchObject({ noMicrophone: MICROPHONE_TEXT });
    model.notNow(B.id);
    expect(door.notNow).not.toHaveBeenCalled();
    expect(model.reported(B.id)).not.toBeNull();
    expect([YES_BUTTON, NOT_NOW_BUTTON]).toHaveLength(2);
  });
});
