/**
 * F-T-033-623: a block or a report that gets no answer within 30 seconds counts as not known to have happened. The app
 * stops waiting; an answer that comes later still counts. No other request has this limit.
 */
import type { AccountId, Report } from "@yaarian/shared";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const SAM = FRIEND as AccountId;
const REPORT: Report = { targetAccountId: SAM, context: "chat", category: "harassment" };
const block = { kind: "block", accountId: SAM } as const;

beforeEach(() => jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] }));
afterEach(() => jest.useRealTimers());

/** A real client whose requests are answered when the test says so. */
function world() {
  const replies: ReturnType<typeof deferred<Response>>[] = [];
  const fetchImpl = (() => {
    const reply = deferred<Response>();
    replies.push(reply);
    return reply.promise;
  }) as unknown as typeof fetch;
  const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "t", fetchImpl });
  const scope = new SessionScope({ api: client, bus: new EventBus() });
  const outbox = safetyOutboxFor(scope)!;
  const late = jest.fn();
  client.lateSuccess.add(late);
  const answer = async (index: number) => {
    replies[index]!.resolve(new Response(null, { status: 204 }));
    await jest.advanceTimersByTimeAsync(0);
  };
  return { client, scope, outbox, late, answer };
}

const outcome = (sending: Promise<void>) => {
  const seen: string[] = [];
  void sending.then(
    () => seen.push("accepted"),
    (error: { code: string }) => seen.push(error.code),
  );
  return seen;
};

describe.each([
  ["block", (client: ApiClient) => client.block({ accountId: SAM }), block],
  ["report", (client: ApiClient) => client.report(REPORT), { kind: "report", report: REPORT }],
] as const)("%s", (_name, send, request) => {
  test("is waited for 30 seconds, then fails like a lost connection; a later success is told", async () => {
    const w = world();
    const seen = outcome(send(w.client));
    await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS - 1);
    expect(seen).toEqual([]);
    await jest.advanceTimersByTimeAsync(1);
    expect([seen, w.late.mock.calls]).toEqual([["network"], []]);
    await w.answer(0);
    expect(w.late.mock.calls).toEqual([[request]]);
  });

  test("answered in time: no late word and no timer left", async () => {
    const w = world();
    const seen = outcome(send(w.client));
    await w.answer(0);
    expect([seen, w.late.mock.calls, jest.getTimerCount()]).toEqual([["accepted"], [], 0]);
  });
});

test("the limit is 30 seconds", () => {
  expect(SAFETY_ANSWER_LIMIT_MS).toBe(30_000);
});

test("Try again is given up after the limit and can be pressed again; a late answer takes the box away", async () => {
  const w = world();
  w.outbox.keep(block, "Sam");
  void w.outbox.retry(SAM);
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  expect(w.outbox.getSnapshot().map((person) => [person.name, person.sending])).toEqual([["Sam", false]]);
  await w.answer(0);
  expect(w.outbox.getSnapshot()).toEqual([]);
});

// 643: no screen acts on a late success itself, so a chat with that person must be left and the friends read again.
test("a late success is handed on as unseen", async () => {
  const w = world();
  const told = jest.fn();
  w.outbox.onSent(told);
  const seen = outcome(w.client.block({ accountId: SAM }));
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  await w.answer(0);
  expect([seen, told.mock.calls]).toEqual([["network"], [[block, true]]]);
});

test("a session that has ended hears no late answer", async () => {
  const w = world();
  const seen = outcome(w.client.block({ accountId: SAM }));
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  w.scope.close();
  w.outbox.keep(block, "Sam", w.outbox.started(block));
  await w.answer(0);
  expect([seen, w.outbox.getSnapshot()]).toEqual([["network"], []]);
});

test("no other request has the limit", async () => {
  const w = world();
  let ended = false;
  void w.client.listFriends().then(
    () => (ended = true),
    () => (ended = true),
  );
  await jest.advanceTimersByTimeAsync(10 * SAFETY_ANSWER_LIMIT_MS);
  expect(ended).toBe(false);
});
