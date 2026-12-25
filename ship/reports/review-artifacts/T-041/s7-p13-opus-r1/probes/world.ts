// The real scope, factory, API builders, joiner, runtime, machine and call controller; a stand-in server and room.
import { PATHS } from "../../../projects/yaarian/apps/mobile/src/api/endpoints";
import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { createPracticeCallApi, type CallApi } from "../../../projects/yaarian/apps/mobile/src/calls/callApi";
import { CallController } from "../../../projects/yaarian/apps/mobile/src/calls/CallController";
import type { CallRuntime } from "../../../projects/yaarian/apps/mobile/src/calls/callRuntime";
import { EventBus } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { practiceRuntimeFor } from "../../../projects/yaarian/apps/mobile/src/practice/practiceScope";
import { SessionScope } from "../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { req } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { FakeApi, FakeClock, FakeMedia } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";

export const CHOICE = { to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" } as const;
export const treq = (n: number) => `treq_${String(n).repeat(22)}`;
export const call = (n: number) => `call_${String(n).repeat(22)}`;
export const view = (n: number, state = "accepted") => ({
  call: {
    id: call(n), kind: "practice", requestId: treq(n), caller: ME, callee: FRIEND, language: "ur", state,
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

export interface Sent {
  at: number;
  line: string;
  signal: AbortSignal | undefined;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

/** Every request waits for the test, but a POST of a request (answered at once with request n) and what `auto` answers. */
export function world() {
  const clock = new FakeClock();
  const start = clock.now();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const sent: Sent[] = [];
  let made = 0;
  const send = (request: { method: string; path: string; signal?: AbortSignal }): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const line = `${request.method} ${request.path}`;
      sent.push({ at: (clock.now() - start) / 1000, line, signal: request.signal, resolve, reject });
      request.signal?.addEventListener("abort", () => reject(new ApiError("network", 0)));
      if (line === `POST ${PATHS.talkRequests}`) {
        made += 1;
        resolve(req({ id: treq(made) }));
      }
    });
  const scope = new SessionScope({ api: { send } as never, bus, schedule: clock.setTimer });
  const controller = new CallController({
    api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: createPracticeCallApi(scope.api),
    selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  bus.subscribe((event) => controller.handleEvent(event));
  const runtime = practiceRuntimeFor(scope, { selfId: ME, calls: { controller } as CallRuntime, now: clock.now, setTimer: clock.setTimer })!;
  const of = (part: string) => sent.filter((item) => item.line.includes(part));
  const ends = (n: number) => of(`/v1/calls/${call(n)}/actions`);
  const gets = (n: number) => of(`GET /v1/calls/${call(n)}`);
  const accept = async (n: number) => {
    bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request: req({ id: treq(n), status: "accepted", callId: call(n) }) } as never);
    await flush();
  };
  const settleAll = async () => {
    for (const item of sent) item.reject(new ApiError("network", 0));
    await flush();
  };
  return { clock, bus, media, sent, scope, controller, runtime, of, ends, gets, accept, settleAll };
}
