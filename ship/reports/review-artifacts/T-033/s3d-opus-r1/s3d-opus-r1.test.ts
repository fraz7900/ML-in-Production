/**
 * T-033 S3d at 9449668d, fresh Opus round 1. Real: AuthController, ScopeOwner, ApiClient, SessionStore, Resource,
 * ConsentSync, CallController, CallSettingsWriter. Fake: fetch, storage and the clock.
 */
import { createCallApi } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import type { ApiClient } from "../src/api/client";
import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, jsonResponse, makeCall } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { app, BASE, DAY, HOUR, iso, KEY, type Sent } from "../test-support/pr200";
import { deferred, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

beforeEach(() => void jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "performance"] }));
afterEach(() => jest.useRealTimers());

const foreign = () => new Response("<html>login</html>", { status: 401 });
const ours = () => jsonResponse({ error: "unauthorized" }, 401);
/** Our head at once, the body only when `text` settles. */
const slow = (text: Promise<string>) => ({ status: 401, ok: false, headers: new Headers(), text: () => text }) as unknown as Response;
const never = () => slow(new Promise<string>(() => undefined));
const isRenewal = (s: Sent) => s.url.endsWith("/v1/session/renew");
const count = (sent: readonly Sent[], method: string, part: string) => sent.filter((s) => s.method === method && s.url.includes(part)).length;
const tick = async (h: { clock: { advance(ms: number): void } }, ms: number, step = 500) => {
  for (let done = 0; done < ms; done += step) {
    h.clock.advance(step);
    await jest.advanceTimersByTimeAsync(step);
    await flush();
  }
};

async function signedIn(other: (sent: Sent) => Promise<Response>, renewal?: () => Promise<Response>) {
  let started = false;
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(BASE + 30 * DAY) },
    reply: async (sent) => {
      if (!isRenewal(sent)) return other(sent);
      return started && renewal !== undefined ? renewal() : jsonResponse({ expiresAt: iso(h.clock.nowMs + 30 * DAY) }, 200);
    },
  });
  await h.auth.load();
  await flush();
  h.clock.advance(HOUR + 1);
  started = true;
  return h;
}

const consent = (mine: boolean) => ({ friendshipId: FRIENDSHIP, warmedUp: true, mine, mutual: false });

test("W1 consent withdrawn behind a foreign 401: said, checked by reads, not sent again", async () => {
  let blocked = false;
  const h = await signedIn(async (s) => (blocked ? foreign() : jsonResponse(consent(s.method === "PUT" ? false : true), 200)));
  const sync = consentSyncFor(h.owner.current()!, FRIENDSHIP as never)!;
  sync.attach();
  await sync.load();
  blocked = true;
  sync.flip(false);
  await flush();
  const now = sync.getSnapshot();
  console.log("W1 at once", JSON.stringify({ notice: now.notice, checking: now.checking, checked: now.view.checked, state: h.auth.getView().state.kind }));
  await tick(h, 10 * 60_000, 1000);
  console.log("W1 after 10 min", JSON.stringify({ puts: count(h.sent, "PUT", "consent"), gets: count(h.sent, "GET", "consent"), renewals: h.renewals() }));
  blocked = false;
  await tick(h, 31_000, 1000);
  console.log("W1 network back", JSON.stringify({ puts: count(h.sent, "PUT", "consent"), checked: sync.getSnapshot().view.checked, checking: sync.getSnapshot().checking, notice: sync.getSnapshot().notice }));
  expect(h.auth.getView().state.kind).toBe("signedIn");
  expect(count(h.sent, "PUT", "consent")).toBe(1);
});

test("W2 calls off behind a stalled 401: fails after 10 s and does not block the next change", async () => {
  const settings = { receiveCalls: true, quietHours: null };
  let stall = true;
  const h = await signedIn(async (s) => (s.method === "PUT" ? (stall ? never() : jsonResponse({ ...settings, receiveCalls: false }, 200)) : jsonResponse(settings, 200)));
  const writer = new CallSettingsWriter(h.owner.current()!.api as never);
  const seen: string[] = [];
  const off = (name: string) => writer.update(() => ({ receiveCalls: false })).then(() => seen.push(`${name} ok`), (e: { code: string }) => seen.push(`${name} ${e.code}`));
  void off("first");
  await flush();
  void off("second");
  await tick(h, 9_500);
  expect(seen).toEqual([]);
  stall = false;
  await tick(h, 1_000);
  expect(seen).toEqual(["first network", "second ok"]);
});

function controllerOf(h: Awaited<ReturnType<typeof signedIn>>, api: ApiClient) {
  return new CallController({
    api: createCallApi(api, { environment: "production", now: () => h.clock.nowMs }),
    selfId: ME, now: () => h.clock.nowMs, setTimer: h.clock.schedule,
    media: { join: () => new Promise(() => undefined) } as never, acceptEnabled: true,
    blockPeer: (peerId) => api.block({ accountId: peerId }),
  });
}

test("W3 block and report behind a foreign 401: told as failed, one request each", async () => {
  const h = await signedIn(async () => foreign());
  const { api } = h.owner.current()!;
  expect(await controllerOf(h, api).blockPeer(FRIEND)).toBe("failed");
  await expect(api.report({ targetAccountId: FRIEND, category: "other", context: "profile" })).rejects.toMatchObject({ code: "network" });
  await tick(h, 60_000, 1000);
  expect([count(h.sent, "POST", "/v1/blocks"), count(h.sent, "POST", "/v1/reports")]).toEqual([1, 1]);
});

test("W4 accept behind a foreign 401: read again until the ring is over, never POSTed twice", async () => {
  let through = false;
  const call = () => makeCall({ caller: FRIEND, callee: ME, createdAt: iso(ring), ringExpiresAt: iso(ring + 60_000), state: "accepted" });
  let ring = 0;
  const h = await signedIn(async () => (through ? jsonResponse({ ...call(), acceptedByThisSession: true }, 200) : foreign()));
  ring = h.clock.nowMs;
  const c = controllerOf(h, h.owner.current()!.api);
  const base = call();
  c.handleEvent({ type: "call.ringing", call: { ...base, state: "ringing", caller: FRIEND, callee: ME } } as never);
  c.accept(c.snapshot().gen, c.snapshot().callId);
  await flush();
  expect(c.snapshot().phase).toBe("accepting");
  await tick(h, 5_000);
  const phase = c.snapshot().phase;
  through = true;
  await tick(h, 3_000);
  console.log("W4", phase, c.snapshot().phase, c.snapshot().endedReason, count(h.sent, "POST", "/actions"), count(h.sent, "GET", CALL_ID));
  expect(count(h.sent, "POST", "/actions")).toBe(1);
});

test("T1 sign-out with a stalled 401 in the drain and on the DELETE stays within 5 + 5 seconds", async () => {
  let stall = false;
  const h = await signedIn(async (s) => (stall ? never() : jsonResponse(consent(true), s.method === "DELETE" ? 204 : 200)));
  const sync = consentSyncFor(h.owner.current()!, FRIENDSHIP as never)!;
  sync.attach();
  await sync.load();
  stall = true;
  sync.flip(false);
  await flush();
  const from = h.clock.nowMs;
  let took = -1;
  void h.auth.signOut().then(() => (took = h.clock.nowMs - from));
  await tick(h, 20_000);
  expect(h.auth.getView().state.kind).toBe("signedOut");
  expect(took).toBeGreaterThan(0);
  expect(took).toBeLessThanOrEqual(10_500);
});

test.each(["ours", "foreign"])("O1 a late body (%s) of the old sign-in leaves a new account alone", async (whose) => {
  const text = deferred<string>();
  const h = await signedIn(async (s) => (s.method === "DELETE" ? new Response(null, { status: 204 }) : slow(text.promise)));
  const old = h.owner.current()!;
  void old.api.listFriends().catch(() => undefined);
  await flush();
  await h.auth.signOut();
  await h.auth.register(REGISTER_FORM);
  await h.auth.settled();
  const before = h.renewals();
  text.resolve(whose === "ours" ? await ours().text() : "<html/>");
  await flush();
  expect(h.auth.token()).toBe(sessionOf("B").sessionToken);
  expect([h.owner.current()!.state, h.storage.data.has(KEY), h.renewals() - before]).toEqual(["open", true, 0]);
});

test("O2 our server's body after 12 seconds: the renewal ends the sign-in instead", async () => {
  const text = deferred<string>();
  const h = await signedIn(async () => slow(text.promise), async () => ours());
  void h.owner.current()!.api.listFriends().catch(() => undefined);
  await tick(h, 9_500);
  expect(h.auth.getView().state.kind).toBe("signedIn");
  await tick(h, 1_000);
  expect(h.auth.getView().state.kind).toBe("signedOut");
  text.resolve(await ours().text());
  await flush();
  expect(h.auth.getView().state.kind).toBe("signedOut");
});

test("O3 a read that is cancelled while our 401's body is on its way still ends the sign-in, through the renewal", async () => {
  const h = await signedIn(
    async (s) => slow(new Promise<string>((_ok, no) => s.init.signal?.addEventListener("abort", () => no(new Error("aborted"))))),
    async () => ours(),
  );
  const abort = new AbortController();
  void createCallApi(h.owner.current()!.api, { environment: "production" }).getCall(CALL_ID, abort.signal).catch(() => undefined);
  await flush();
  abort.abort();
  await flush();
  await h.auth.settled();
  expect(h.auth.getView().state.kind).toBe("signedOut");
});

test("L1 an hour of foreign 401s to everything, a request each second: the renewals stay 15 s apart, one at a time", async () => {
  const at: number[] = [];
  const h = await signedIn(async () => foreign(), async () => (at.push(h.clock.nowMs), foreign()));
  for (let s = 0; s < 3600; s += 1) {
    void h.client.listFriends().catch(() => undefined);
    await flush();
    h.clock.advance(1000);
  }
  const gaps = at.slice(1).map((t, i) => t - at[i]!);
  console.log("L1", at.length, Math.min(...gaps));
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(15_000);
  expect(h.auth.getView().state.kind).toBe("signedIn");
}, 60_000);

test("R1 storage that keeps failing: one read per return, the buttons come back, and Sign in again works", async () => {
  const h = app({ seed: sessionOf("A") });
  const get = h.storage.getItem;
  let reads = 0;
  h.storage.getItem = async (key) => {
    if (key === KEY) { reads += 1; throw new Error("locked"); }
    return get(key);
  };
  await h.auth.load();
  for (let i = 0; i < 20; i += 1) {
    h.auth.onForeground();
    h.auth.onForeground();
    await flush();
    expect(h.auth.getView().state.kind).toBe("storageError");
  }
  expect(reads).toBe(21);
  await h.auth.startOver();
  expect(h.auth.getView().state.kind).toBe("signedOut");
});
