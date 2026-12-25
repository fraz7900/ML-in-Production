// Review of T-041 S7 P6c: F-T-041-2403 protects three lists of listeners; the own state's is a fourth.
import type { AnswerRuntime } from "../src/practice/AnswerRuntime";
import { createMeeting } from "../src/practice/meeting";
import { createOwnState } from "../src/practice/ownState";
import type { PracticeRuntime } from "../src/practice/PracticeRuntime";
import { SessionScope } from "../src/sync/sessionScope";
import { FakeClock, settle } from "../test-support/callFakes";

it("OPEN: a screen that throws at the own state does not cut the sign-out short", async () => {
  const own = createOwnState(() => Promise.resolve("ready" as const));
  let ended = false;
  const side = { subscribe: () => () => undefined, snapshot: () => ({ phase: "none", connecting: false }), callSlot: () => undefined, close: () => undefined };
  const asker = { ...side, finish: () => Promise.resolve() } as unknown as PracticeRuntime;
  // An End that needs a moment.
  const answer = { ...side, finish: () => new Promise<void>((done) => setTimeout(() => ((ended = true), done()), 20)) } as unknown as AnswerRuntime;
  const scope = new SessionScope({ api: {} as never, bus: {} as never, schedule: new FakeClock().setTimer });
  const { session } = scope.owned("practice", () => {
    const meeting = createMeeting(asker, answer, own);
    return { session: meeting.session, finish: meeting.session.finish, close: meeting.session.close };
  })!;
  await settle();
  session.own.subscribe(() => { throw new Error("screen"); });
  const outcome = await scope.drain().then(() => "drained", () => "broken off");
  expect([outcome, ended]).toEqual(["drained", true]);
});
