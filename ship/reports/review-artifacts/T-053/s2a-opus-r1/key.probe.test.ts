// Review only: the key and the coming back, at the session's own controller.
import { KEY, FRIEND, FRIENDSHIP, deferred, flush, forbidden, jsonResponse, suspendedUntil, world } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const active = () => jsonResponse({ status: "active" });
const barred = (w: Awaited<ReturnType<typeof world>>) => w.auth.getView().barred;
const signedIn = (w: Awaited<ReturnType<typeof world>>) => w.auth.getView().state.kind === "signedIn" && w.storage.data.get(KEY) !== undefined;

it.each<[string, () => Response]>([
  ["our 403", forbidden],
  ["a proxy's 403", () => new Response("<html>no</html>", { status: 403 })],
  ["a 403 whose body never ends", () => new Response(new ReadableStream({}), { status: 403 })],
  ["our 503", () => jsonResponse({ error: "internal" }, 503)],
  ["a proxy's 401", () => new Response("<html>login</html>", { status: 401 })],
])("%s on renewal, on a list, on the status, and at once: the key stays", async (_, answer) => {
  jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate"] });
  try {
    const w = await world();
    w.server.renew = answer;
    w.server.status = answer;
    w.answers.set("GET /v1/friendships", answer);
    const list = w.scope().api.listFriends().catch((error: { code: string }) => error.code);
    for (let n = 0; n < 40; n += 1) { jest.advanceTimersByTime(1000); await Promise.resolve(); await new Promise((r) => setImmediate(r)); }
    await list;
    w.auth.onForeground();
    for (let n = 0; n < 40; n += 1) { jest.advanceTimersByTime(1000); await new Promise((r) => setImmediate(r)); }
    expect(signedIn(w)).toBe(true);
  } finally { jest.useRealTimers(); }
});

it("our 401 ends it: on a request, on the question, on the renewal, also while barred", async () => {
  for (const where of ["request", "question"]) {
    const w = await world();
    await w.refused();
    await flush();
    expect(barred(w)).not.toBeNull();
    const no = () => jsonResponse({ error: "unauthorized" }, 401);
    if (where === "question") { w.server.status = no; await w.auth.checkAccount(); }
    else { w.answers.set("GET /v1/friendships", no); await w.scope().api.listFriends().catch(() => undefined); }
    await flush();
    expect([where, w.auth.getView().state.kind, w.storage.data.get(KEY), barred(w)]).toEqual([where, "signedOut", undefined, null]);
  }
});

it("a 403 of a request from before the lift comes after it: what happens to a new call", async () => {
  const w = await world();
  const late = w.hold("GET /v1/me/profile");
  const old = w.scope().api.getMyProfile().catch((error: { code: string }) => error.code);
  await w.refused();
  await flush();
  w.server.barred = false;
  w.server.status = active;
  await w.auth.checkAccount();
  expect(barred(w)).toBeNull();
  const call = w.calls()!.controller;
  const line = `POST /v1/calls`;
  w.hold(line);
  call.start(FRIENDSHIP as never, FRIEND as never);
  await flush();
  const before = call.snapshot().phase;
  late.resolve(forbidden());
  await old;
  const inBetween = barred(w);
  await flush();
  console.log("late 403:", { listed: old !== undefined, before, after: call.snapshot().phase, barredInBetween: inBetween !== null, barredAtTheEnd: barred(w) !== null, sent: w.lines().slice(-3) });
});

it("two questions at one return: the first says active, the second gets no answer", async () => {
  const w = await world();
  await w.refused();
  await flush();
  const first = deferred<Response>();
  const second = deferred<Response>();
  const queue = [first, second];
  w.server.status = () => queue.shift()!.promise;
  void w.auth.checkAccount();
  void w.auth.checkAccount();
  first.resolve(active());
  await flush();
  second.resolve(jsonResponse({ error: "internal" }, 503));
  await flush();
  console.log("active then nothing:", barred(w));
});

it("the question of a socket closing, answered 'active' late, does not open what a newer 403 closed", async () => {
  const w = await world();
  const slow = deferred<Response>();
  const answers = [() => slow.promise, () => jsonResponse(suspendedUntil(null))];
  w.server.status = () => answers.shift()!();
  void w.auth.checkAccount();
  await w.refused();
  await flush();
  slow.resolve(active());
  await flush();
  expect(barred(w)?.status).toMatchObject({ status: "suspended" });
});

it("an open app whose question says suspended just before the lift opens again only by a question: nothing is asked by itself", async () => {
  const w = await world();
  await w.refused();
  await flush();
  const at = w.sent.length;
  w.server.status = () => jsonResponse(suspendedUntil("2020-06-01T00:00:00.000Z"));
  await w.auth.checkAccount();
  await w.pass(120_000);
  expect(w.lines(at)).toEqual(["GET /v1/account/status"]);
  expect(barred(w)?.status).toMatchObject({ until: "2020-06-01T00:00:00.000Z" });
});
