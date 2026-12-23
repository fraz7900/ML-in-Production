/**
 * F-T-015-603: the 401 fence end to end. A delayed 401 for session A, delivered through the REAL pinned transport
 * (`openScope` -> `ApiClient.forSession` -> `createCallApi`) while session B has its own call in flight, destroys A's
 * runtime before the body is read and never touches B.
 */
import { ApiClient } from "../src/api/client";
import { createCallApi } from "../src/calls/callApi";
import { createCallRuntime } from "../src/calls/callRuntime";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { openScope } from "../src/sync/sessionScope";
import { FakeClock, incoming, ringing } from "../test-support/callFakes";
import { CALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { deferred, sessionOf, tokenFor } from "../test-support/storageFakes";

interface Sent {
  path: string;
  method: string;
  bearer: string;
  signal: AbortSignal | null | undefined;
  answer: ReturnType<typeof deferred<Response>>;
}

function transport() {
  const sent: Sent[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    const answer = deferred<Response>();
    const headers = init.headers as Record<string, string>;
    sent.push({ path: new URL(url).pathname, method: init.method ?? "GET", bearer: headers.Authorization ?? "", signal: init.signal, answer });
    return answer.promise;
  }) as unknown as typeof fetch;
  const root = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => null, fetchImpl });
  return { root, sent, by: (letter: string) => sent.filter((item) => item.bearer === `Bearer ${tokenFor(letter)}`) };
}

function session(root: ApiClient, letter: string, rejected: string[]) {
  const clock = new FakeClock();
  const scope = openScope({ rootApi: root, session: sessionOf(letter), onRejected: (token) => rejected.push(token) });
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const selfId = sessionOf(letter).accountId;
  const runtime = scope.owned("calls", () =>
    createCallRuntime({
      api: createCallApi(scope.api, { environment: "test" }),
      bus: scope.bus,
      selfId,
      environment: "production",
      blockPeer: () => Promise.resolve(),
      native,
      now: clock.now,
      setTimer: clock.setTimer,
      acceptEnabled: true,
    }),
  )!;
  const ring = () => {
    const call = incoming(clock, { caller: sessionOf("C").accountId, callee: sessionOf(letter).accountId });
    scope.bus.publish(ringing(call));
    runtime.controller.accept(runtime.controller.snapshot().gen, call.id);
  };
  return { scope, runtime, ring, clock };
}

test("a delayed 401 for A closes A's scope and destroys A's call before anything else is sent, and leaves B's call alone", async () => {
  const net = transport();
  const rejected: string[] = [];
  const a = session(net.root, "A", rejected);
  const b = session(net.root, "B", rejected);
  a.ring();
  b.ring();
  await flush();
  expect(net.by("A")).toHaveLength(1);
  expect(net.by("B")).toHaveLength(1);
  expect(a.runtime.controller.snapshot().phase).toBe("accepting");
  expect(b.runtime.controller.snapshot().phase).toBe("accepting");

  net.by("A")[0]!.answer.resolve(jsonResponse({ error: "unauthorized" }, 401));
  await flush();

  expect(rejected).toEqual([tokenFor("A")]);
  expect(a.scope.state).toBe("closed");
  expect(a.runtime.controller.snapshot().phase).toBe("idle");
  expect(net.by("A")).toHaveLength(1); // nothing further was sent for A (no compensating decline or end)
  // B is untouched: still accepting, its request live, and its later reply is still honoured.
  expect(b.scope.state).toBe("open");
  expect(b.runtime.controller.snapshot()).toMatchObject({ phase: "accepting", callId: CALL_ID });
  expect(net.by("B")[0]!.signal?.aborted).not.toBe(true);
  const call = incoming(b.clock, { caller: sessionOf("C").accountId, callee: sessionOf("B").accountId, state: "accepted" });
  net.by("B")[0]!.answer.resolve(jsonResponse({ ...call, acceptedByThisSession: true }));
  await flush();
  expect(b.runtime.controller.snapshot().phase).not.toBe("accepting");
  expect(b.runtime.controller.snapshot().phase).not.toBe("idle");
});
