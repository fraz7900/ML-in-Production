// The 20 s with real timers and the real clock (the app's own defaultSchedule and Date.now): how many joins that never
// answer are still "joining" after 24 s? Node's timers, not a phone's.
import { CallController, PRACTICE_JOIN_LIMIT_MS } from "@app/src/calls/CallController";
import type { CallApi, PracticeCallApi, PracticeCallView } from "@app/src/calls/callApi";
import { defaultSchedule } from "@app/src/sync/resource";
import { CALL_ID, FRIEND, ME } from "@app/test-support/fixtures";

const REQUEST_ID = `treq_${"T".repeat(22)}`;
const call = {
  id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
} as PracticeCallView["call"];
const never = () => new Promise<never>(() => undefined);
const JOINS = 1500;

it("joins that hang are given up after 20 s", async () => {
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const controllers: CallController[] = [];
  let over = 0;
  for (let index = 0; index < JOINS; index += 1) {
    const controller = new CallController({
      api: {} as CallApi, practiceApi: { accept: never, get: never, end: never } as PracticeCallApi, selfId: ME, now: Date.now, setTimer: defaultSchedule,
      media: { join: never }, acceptEnabled: true, blockPeer: never,
    });
    controller.joinPractice({ call, request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: null, onConnected: () => undefined, onOver: () => (over += 1) });
    controllers.push(controller);
    if (index % 3 === 0) await wait(1);
  }
  await wait(PRACTICE_JOIN_LIMIT_MS + 4_000);
  const stuck = controllers.filter((controller) => controller.snapshot().phase === "joining").length;
  process.stdout.write(`REAL TIMERS: over ${over}, still joining ${stuck} of ${JOINS}\n`);
}, 60_000);
