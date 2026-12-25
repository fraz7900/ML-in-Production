// Review of T-041 S7 P5a3 (delta): the machine itself, with every way a card can come into sight, sleep, and living requests.
// A name that begins with OPEN is a case that the code at 1cb09e69 does not hold.
import type { AccountId, TalkRequest } from "@yaarian/shared";

import { ANSWER_IDLE, card, next, type AnswerEffect, type AnswerInput, type AnswerState } from "../../../projects/yaarian/apps/mobile/src/practice/answerMachine";
import { req } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { FRIEND, ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";

const A = req({ requester: FRIEND, recipient: ME });
const OTHER = `acct_${"C".repeat(22)}` as AccountId;
const B = { ...A, id: `treq_${"U".repeat(22)}`, requester: OTHER, createdAt: "2026-12-16T12:00:01.000Z", expiresAt: "2026-12-16T12:01:01.000Z" } as typeof A;
const shown = (s: AnswerState) => card(s)?.request.id ?? null;
const view = { call: { id: `call_${"C".repeat(22)}`, state: "accepted" }, acceptedByThisSession: true } as never;

function drive(inputs: readonly AnswerInput[], from: AnswerState = ANSWER_IDLE(ME)) {
  let state = from;
  const effects: AnswerEffect[][] = [];
  for (const input of inputs) {
    const step = next(state, input);
    state = step.state;
    effects.push([...step.effects]);
  }
  return { state, effects, last: effects.at(-1)! };
}
const ev = (request: TalkRequest, now: number): AnswerInput => ({ type: "event", request, now });

describe("a yes to A is out or its text is up; B's length runs out behind it; then it ends in each way", () => {
  const start: AnswerInput[] = [ev(A, 0), ev(B, 10), { type: "yes", requestId: A.id, now: 1_500 }];
  const taken: AnswerInput[] = [{ type: "accepted", requestId: A.id, view, now: 2_000 }];
  const at = 70_000;
  it.each<[string, AnswerInput[]]>([
    ["cancel while sending", [...start, { type: "cancel", requestId: A.id, now: at }]],
    ["a block of A while sending", [...start, { type: "blocked", accountId: FRIEND, now: at }]],
    ["a block of A while joining", [...start, ...taken, { type: "blocked", accountId: FRIEND, now: at }]],
    ["cancel while joining", [...start, ...taken, { type: "cancel", requestId: A.id, now: at }]],
    ["joined, before the call's screen is told", [...start, ...taken, { type: "joined", requestId: A.id, now: at }]],
    ["the join over, silent", [...start, ...taken, { type: "joinOver", requestId: A.id, silent: true, now: at }]],
    ["the join over, its text closed", [...start, ...taken, { type: "joinOver", requestId: A.id, silent: false, now: 5_000 }, { type: "close", requestId: A.id, now: at }]],
    ["not found, its text closed", [...start, { type: "failed", of: "accept", requestId: A.id, failure: { kind: "not_found" }, now: 2_000 }, { type: "close", requestId: A.id, now: at }]],
    ["the front changed under the text, then closed", [...start, { type: "failed", of: "accept", requestId: A.id, failure: { kind: "conflict" }, now: 2_000 }, ev({ ...A, status: "closed" } as typeof A, 3_000), { type: "close", requestId: A.id, now: at }]],
    ["foreground under the text, then closed", [...start, { type: "failed", of: "accept", requestId: A.id, failure: { kind: "not_found" }, now: 2_000 }, { type: "foreground", now: 65_000 }, { type: "close", requestId: A.id, now: at }]],
    ["a ring under the text, over before Close", [...start, { type: "failed", of: "accept", requestId: A.id, failure: { kind: "not_found" }, now: 2_000 }, { type: "callSlot", slot: "ringing", now: 60_000 }, { type: "callSlot", slot: "free", now: 65_000 }, { type: "close", requestId: A.id, now: at }]],
    ["Close under a ring, then the ring ends", [...start, { type: "failed", of: "accept", requestId: A.id, failure: { kind: "not_found" }, now: 2_000 }, { type: "callSlot", slot: "ringing", now: 60_000 }, { type: "close", requestId: A.id, now: 65_000 }, { type: "callSlot", slot: "free", now: at }]],
  ])("%s", (_, inputs) => {
    const out = drive(inputs);
    expect([shown(out.state), out.last.filter((e) => e.type === "readCard").length]).toEqual([null, 1]);
    // The read finds it open: it is drawn, and read again. It finds it closed: it is gone.
    const open = drive([{ type: "cardRead", request: B, now: at + 100 }], out.state);
    expect(shown(open.state)).toBe(B.id);
    expect(open.last).toContainEqual({ type: "setTimer", timer: "card", requestId: B.id, delayMs: 10_000 });
    expect(shown(drive([{ type: "cardRead", request: { ...B, status: "closed" } as typeof B, now: at + 100 }], out.state).state)).toBeNull();
    // The read fails: a timer runs, and a list brings it back.
    const failed = drive([{ type: "cardFailed", requestId: B.id, failure: { kind: "no_answer" } as never, now: at + 100 }], out.state);
    expect(failed.last).toContainEqual({ type: "setTimer", timer: "card", requestId: B.id, delayMs: 10_000 });
    expect(shown(drive([{ type: "list", requests: [B], startedAt: at + 200, now: at + 300 }], failed.state).state)).toBe(B.id);
  });
});

it("foreground while a card read is out from before: its answer is not enough, one more read, never two at once", () => {
  const out = drive([ev(A, 0), { type: "timer", timer: "card", requestId: A.id, now: 62_000 }]);
  expect(out.last).toEqual([{ type: "readCard", requestId: A.id }]);
  const back = drive([{ type: "foreground", now: 600_000 }], out.state);
  expect([shown(back.state), back.last]).toEqual([null, [{ type: "readList" }]]);
  const old = drive([{ type: "cardRead", request: A, now: 600_100 }], back.state);
  expect([shown(old.state), old.last]).toEqual([null, [{ type: "readCard", requestId: A.id }]]);
  expect(shown(drive([{ type: "cardRead", request: A, now: 600_200 }], old.state).state)).toBe(A.id);
});

it("foreground again and again without a network: never more than one read out, and a later list brings the card back", () => {
  let state = drive([ev(A, 0)]).state;
  let out = 0;
  for (let i = 0; i < 30; i += 1) {
    const now = 100_000 + i * 700;
    const step = drive([{ type: "foreground", now }], state);
    out += step.last.filter((e) => e.type === "readCard").length;
    expect(out).toBeLessThanOrEqual(1);
    state = step.state;
    expect(shown(state)).toBeNull();
    if (i % 10 === 9 && out === 1) {
      const failed = drive([{ type: "cardFailed", requestId: A.id, failure: { kind: "no_answer" } as never, now: now + 1 }], state);
      out = failed.last.filter((e) => e.type === "readCard").length;
      state = failed.state;
    }
  }
  expect(shown(drive([{ type: "list", requests: [A], startedAt: 200_000, now: 200_100 }], state).state)).toBe(A.id);
});

it("OPEN: the server took my yes to A and so closed B (event lost); the call never comes about; B stands there with both answers", () => {
  const out = drive([
    ev(A, 0), ev(B, 10), { type: "yes", requestId: A.id, now: 1_500 }, { type: "accepted", requestId: A.id, view, now: 2_000 },
    { type: "joinOver", requestId: A.id, silent: true, now: 12_000 },
  ]);
  const timer = out.last.find((e) => e.type === "setTimer" && e.timer === "card");
  process.stdout.write(`B drawn: ${shown(out.state) === B.id}, first read ${JSON.stringify(timer)}\n`);
  expect(shown(out.state)).toBeNull();
});
