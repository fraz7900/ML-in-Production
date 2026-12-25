// The real scope, factory, API builders, joiner, runtime, machine and call controller; a stand-in server and room.
// After the P4 review's probes. The test that uses it puts the practice switch on and mocks the two Expo modules.
import { PATHS } from "../src/api/endpoints";
import { ApiError } from "../src/api/errors";
import { createPracticeCallApi, type CallApi } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import type { CallRuntime } from "../src/calls/callRuntime";
import { EventBus } from "../src/events/bus";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { SessionScope } from "../src/sync/sessionScope";
import { req } from "./askHarness";
import { FakeApi, FakeClock, FakeMedia } from "./callFakes";
import { FRIEND, ME } from "./fixtures";

export const CHOICE = { to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" } as const;
const treq = (n: number) => `treq_${String(n).repeat(22)}`;
const callId = (n: number) => `call_${String(n).repeat(22)}`;
export const view = (n: number, state = "accepted") => ({
  call: {
    id: callId(n), kind: "practice", requestId: treq(n), caller: ME, callee: FRIEND, language: "ur", state,
    createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
  },
});
export const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 40; turn += 1) await Promise.resolve();
};
export async function pass(clock: FakeClock, ms: number, step = 100): Promise<void> {
  for (let gone = 0; gone < ms; gone += step) {
    clock.advance(Math.min(step, ms - gone));
    await flush();
  }
}

interface Sent {
  line: string;
  body: unknown;
  signal: AbortSignal | undefined;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

/** Every request waits for the test, but a POST of a request: answered at once with request n, a 409 or a 503. */
export function askWorld({ conflict = false, down = false } = {}) {
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const sent: Sent[] = [];
  let made = 0;
  const send = (request: { method: string; path: string; body?: unknown; signal?: AbortSignal }): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const line = `${request.method} ${request.path}`;
      sent.push({ line, body: request.body, signal: request.signal, resolve, reject });
      request.signal?.addEventListener("abort", () => reject(new ApiError("network", 0)));
      // A server in trouble: every create and every list is answered with 503.
      if (down && request.path === PATHS.talkRequests) return reject(new ApiError("internal" as never, 503));
      if (line !== `POST ${PATHS.talkRequests}`) return;
      if (conflict) reject(new ApiError("conflict", 409));
      else resolve(req({ id: treq((made += 1)) }));
    });
  const getProfile = () => Promise.resolve({ handle: "kite_runner" });
  const scope = new SessionScope({ api: { send, getProfile } as never, bus, schedule: clock.setTimer });
  const controller = new CallController({
    api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: createPracticeCallApi(scope.api),
    selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  bus.subscribe((event) => controller.handleEvent(event));
  const runtime = practiceRuntimeFor(scope, { selfId: ME, calls: { controller } as CallRuntime, now: clock.now, setTimer: clock.setTimer })!;
  const of = (line: string) => sent.filter((item) => item.line === line);
  const ends = (n: number) => of(`POST /v1/calls/${callId(n)}/actions`);
  const gets = (n: number) => of(`GET /v1/calls/${callId(n)}`);
  /** The person asks, and request n is accepted. */
  const accept = async (n: number) => {
    bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request: req({ id: treq(n), status: "accepted", callId: callId(n) }) } as never);
    await flush();
  };
  const ask = async () => {
    runtime.ask(CHOICE);
    await flush();
  };
  const settleAll = async () => {
    for (const item of sent) item.reject(new ApiError("network", 0));
    await flush();
  };
  return { bus, clock, media, scope, controller, runtime, of, ends, gets, accept, ask, settleAll };
}
