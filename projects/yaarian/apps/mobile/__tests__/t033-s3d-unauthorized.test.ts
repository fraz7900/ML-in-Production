/**
 * T-033 S3d (F-T-033-384, D-348): a sign-in given up is an account lost for good (D-341). Only our own server's 401 ends
 * it, on every signed-in request. Any other 401 is an ordinary failed request, and the app asks our server itself,
 * through the renewal, whether the sign-in still holds.
 */
import { CallConsentConfirmError, CallConsentConfirmErrorCode } from "@yaarian/shared";

import type { ApiClient } from "../src/api/client";
import { appOwnerFor } from "../src/session/appOwner";
import { SESSION_ENDED_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY, type Sent } from "../test-support/pr200";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

afterEach(() => jest.useRealTimers());

/** Our server's 401, as the contract has it. */
const OURS = JSON.stringify(CallConsentConfirmError.parse({ error: CallConsentConfirmErrorCode.enum.unauthorized }));
const answer = (body: string | null) => new Response(body, { status: 401 });
const FOREIGN: [string, string | null][] = [
  ["a login page", "<html>Sign in to this network</html>"],
  ["an empty body", null],
  ["our body with one field more", JSON.stringify({ ...(JSON.parse(OURS) as object), message: "x" })],
  ["another code", JSON.stringify({ error: "forbidden" })],
];

const isRenewal = (sent: Sent): boolean => sent.url.endsWith("/v1/session/renew");

/**
 * Signed in with a sign-in the start's renewal moved to 30 days, an hour later: nothing is due and nothing is held
 * back, so whatever renewal follows is asked because of the 401.
 */
async function idle(other: (sent: Sent) => Promise<Response>, renewal?: () => Promise<Response>) {
  let started = false;
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(BASE + 365 * DAY) },
    reply: async (sent) => {
      if (!isRenewal(sent)) return other(sent);
      if (started && renewal !== undefined) return renewal();
      return jsonResponse({ expiresAt: iso(h.clock.nowMs + 365 * DAY) }, 200);
    },
  });
  await h.auth.load();
  await flush();
  h.clock.advance(HOUR + 1);
  started = true;
  return h;
}

const scopeApi = (h: Awaited<ReturnType<typeof idle>>): ApiClient => h.owner.current()!.api;
const failureOf = (request: Promise<unknown>): Promise<unknown> => request.then(() => "answered", (failure: unknown) => failure);
const kept = (h: Awaited<ReturnType<typeof idle>>) => [h.auth.getView().state.kind, h.storage.data.has(KEY)];

test.each(FOREIGN)("384 a 401 with %s signs nobody out: the request fails as unreachable, and our server is asked once", async (_name, body) => {
  const h = await idle(async () => answer(body));
  for (const api of [scopeApi(h), h.client]) {
    expect(await failureOf(api.listFriends())).toMatchObject({ code: "network", status: 0 });
    await flush();
  }
  await h.auth.settled();
  expect(kept(h)).toEqual(["signedIn", true]);
  expect(h.owner.current()!.state).toBe("open");
  expect(h.renewals()).toBe(2); // the start's, and one for the two 401s: the success blocks for the hour
});

test("384 our server's 401 ends the sign-in and closes the scope before the caller gets the reply", async () => {
  const h = await idle(async () => answer(OURS));
  const scope = h.owner.current()!;
  const seen = await scope.api.listFriends().catch(() => [scope.state, h.auth.getView().state.kind, h.renewals()]);
  expect(seen).toEqual(["closed", "signedOut", 1]);
  await h.auth.settled();
  expect(h.storage.data.has(KEY)).toBe(false);
});

test("384 a sign-in our server has ended, hidden by a rewritten 401, ends at once through the renewal", async () => {
  const h = await idle(async () => answer("<html/>"), async () => answer(OURS));
  await failureOf(scopeApi(h).listFriends());
  await flush();
  await h.auth.settled();
  expect(kept(h)).toEqual(["signedOut", false]);
  expect(h.auth.getView().error).toBe(SESSION_ENDED_TEXT);
});

test("384 the question keeps the renewal's limits: one at a time, and 15 seconds after no answer", async () => {
  const reply = deferred<Response>();
  let asked = 0;
  const h = await idle(async () => answer("<html/>"), () => (++asked === 1 ? reply.promise : Promise.resolve(answer("<html/>"))));
  const refused = async () => {
    await failureOf(scopeApi(h).listFriends());
    await flush();
  };
  await refused();
  await refused();
  expect(h.renewals()).toBe(2); // the start's, and the one under way
  reply.resolve(answer("<html/>"));
  await flush();
  h.clock.advance(14_000);
  await refused();
  expect(h.renewals()).toBe(2);
  h.clock.advance(1_001);
  await refused();
  expect(h.renewals()).toBe(3);
  expect(kept(h)).toEqual(["signedIn", true]);
});

test("384 the renewal's own foreign 401 asks no second time", async () => {
  const h = app({ seed: { ...sessionOf("A"), expiresAt: iso(BASE + 365 * DAY) }, reply: async () => answer("<html/>") });
  await h.auth.load();
  await flush();
  await h.auth.settled();
  expect([h.renewals(), h.auth.getView().state.kind]).toEqual([1, "signedIn"]);
});

test("384 a late foreign 401 to an earlier account's request asks nothing for the present one", async () => {
  const h = await idle(async () => answer("<html/>"));
  h.auth.checkSignIn(sessionOf("Z").sessionToken);
  await flush();
  expect(h.renewals()).toBe(1);
});

test("384 a 401 whose body never ends holds its request for 10 seconds, then fails as unreachable", async () => {
  jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "performance"] });
  const stalled = () => ({ status: 401, ok: false, headers: new Headers(), text: () => new Promise<string>(() => undefined) }) as unknown as Response;
  const h = await idle(async () => stalled());
  let outcome: unknown = "waiting";
  void failureOf(scopeApi(h).listFriends()).then((settled) => (outcome = settled));
  await flush();
  await jest.advanceTimersByTimeAsync(9_999);
  expect([outcome, h.renewals()]).toEqual(["waiting", 1]);
  await jest.advanceTimersByTimeAsync(1);
  await flush();
  expect(outcome).toMatchObject({ code: "network", status: 0 });
  expect(kept(h)).toEqual(["signedIn", true]);
  expect(h.renewals()).toBe(2);
});

test("384 the running app: the renewal is not asked again because of its own 401, however late its body gives up", async () => {
  jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "performance"] });
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + 365 * DAY) }) });
  const stalled = { status: 401, ok: false, headers: new Headers(), text: () => new Promise<string>(() => undefined) } as unknown as Response;
  let renewals = 0;
  // The head of the reply comes after 9 s, so the body gives up after 19 s: the attempt is over and its wait too.
  const fetchImpl = (async () => {
    renewals += 1;
    return new Promise<Response>((resolve) => setTimeout(() => resolve(stalled), 9_000));
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(new SessionStore(storage, () => INSTALL_ID), { origins: { http: "https://api.example.test", ws: "wss://api.example.test" }, fetchImpl });
  owner.screenShown();
  await flush();
  await jest.advanceTimersByTimeAsync(40_000);
  await flush();
  expect([renewals, owner.auth.getView().state.kind]).toEqual([1, "signedIn"]);
});

/** The wiring of the running app itself, not the copy in `test-support`. */
test.each(["the root client", "the scope's client"])("384 the running app: a foreign 401 on %s asks our server and keeps the sign-in; ours then ends it", async (which) => {
  jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "performance"] });
  // Nothing is due, so no check of its own follows the start's unanswered renewal: only a 401 makes the app ask.
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + 365 * DAY) }) });
  const renewals: unknown[] = [];
  let body = "<html/>";
  const fetchImpl = (async (url: string) => {
    if (url.endsWith("/v1/session/renew")) renewals.push(url);
    return url.endsWith("/v1/session/renew") ? new Response(null, { status: 503 }) : answer(body);
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(new SessionStore(storage, () => INSTALL_ID), { origins: { http: "https://api.example.test", ws: "wss://api.example.test" }, fetchImpl });
  owner.screenShown();
  await flush();
  const api = which === "the root client" ? owner.api : owner.scopes.current()!.api;
  await jest.advanceTimersByTimeAsync(16_000); // past the wait of the start's attempt
  expect(renewals.length).toBe(1);
  expect(await failureOf(api.listFriends())).toMatchObject({ code: "network" });
  await flush();
  expect([owner.auth.getView().state.kind, storage.data.has(KEY), renewals.length]).toEqual(["signedIn", true, 2]);
  body = OURS;
  await failureOf(api.listFriends());
  await owner.auth.settled();
  expect([owner.auth.getView().state.kind, storage.data.has(KEY)]).toEqual(["signedOut", false]);
});
