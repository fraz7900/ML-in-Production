// Review of T-041 S7 P10b: how long a card whose request is over stands there after "Close" of the panel. F-T-041-2598.
// Compared: a card that came back from a friend's ring at the same moment (it is read before it is drawn).
import * as React from "react";
import { PracticeRuntime } from "../src/practice/PracticeRuntime";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import { ANSWER_IDLE, card, next, type AnswerInput, type AnswerState } from "../src/practice/answerMachine";
import { req } from "../test-support/askHarness";
import { ME } from "../test-support/fixtures";

jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));
void React; void PracticeRuntime; void createPracticeCard;

const CARD = req({ requester: "acct_EEEEEEEEEEEEEEEEEEEEEE" as never, recipient: ME });

/** The machine with every read failing (no network) and no event: the seconds at which it offers a card to draw. */
function offered(extra: readonly AnswerInput[] = []): number[] {
  let state: AnswerState = ANSWER_IDLE(ME);
  let timers: { at: number; input: AnswerInput }[] = [];
  const feed = (input: AnswerInput) => {
    const step = next(state, input);
    state = step.state;
    for (const effect of step.effects) {
      if (effect.type === "setTimer" && effect.timer === "card") {
        const at = input.now + effect.delayMs;
        timers = [...timers.filter((one) => (one.input as { requestId?: string }).requestId !== effect.requestId), { at, input: { type: "timer", timer: "card", requestId: effect.requestId, now: at } }];
      }
      if (effect.type === "readCard") timers = [...timers, { at: input.now + 1_000, input: { type: "cardFailed", requestId: effect.requestId, failure: { kind: "unreachable" } as never, now: input.now + 1_000 } }];
    }
  };
  feed({ type: "event", request: CARD, now: 0 });
  const seconds: number[] = [];
  for (let now = 0; now <= 200_000; now += 1_000) {
    const due = [...timers.filter((one) => one.at <= now).map((one) => one.input), ...extra.filter((one) => one.now === now)];
    timers = timers.filter((one) => one.at > now);
    for (const input of due) feed({ ...input, now } as AnswerInput);
    if (card(state) !== null) seconds.push(now / 1_000);
  }
  return seconds;
}

it("the seconds after the request's end at which Close would draw the card, without a network", () => {
  const panel = offered();
  const ring = offered([{ type: "callSlot", slot: "ringing", now: 30_000 }, { type: "callSlot", slot: "free", now: 65_000 }]);
  process.stdout.write(`${JSON.stringify({ lengthS: (Date.parse(CARD.expiresAt) - Date.parse(CARD.createdAt)) / 1000, afterPanelLast: panel.at(-1), afterRing: ring.filter((s) => s >= 60) })}\n`);
  expect(panel.length).toBeGreaterThan(0);
});
