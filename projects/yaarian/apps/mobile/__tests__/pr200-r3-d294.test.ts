/** PR #200 final narrow pass (D-294): Astra r2 (281, 245, 282, 284, 285) and Opus r3 (261: G1, G2). */
import { SESSION_ENDED_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const seed = { ...sessionOf("A"), expiresAt: iso(BASE + DAY) };
const offline = async () => new Response(null, { status: 503 });
const summary = (h: ReturnType<typeof app>) => [h.auth.getView().state.kind, h.storage.data.has(KEY)];

test("281 late 401 after timeout and a successful second renewal must not sign the user out", async () => {
  const late = deferred<Response>();
  let count = 0;
  const fresh = iso(BASE + 30 * DAY);
  const h = app({ seed, reply: async () => (++count === 1 ? late.promise : jsonResponse({ expiresAt: fresh }, 200)) });
  await h.auth.load();
  await flush();
  h.clock.advance(10_000);
  await flush();
  expect(h.sent[0]!.init.signal!.aborted).toBe(true);
  h.clock.advance(HOUR);
  h.auth.onForeground();
  await flush();
  await h.auth.settled();
  expect(h.renewals()).toBe(2);
  expect(h.storage.data.has(KEY)).toBe(true);
  expect((JSON.parse(h.storage.data.get(KEY)!) as { expiresAt: string }).expiresAt).toBe(fresh);
  late.resolve(jsonResponse({ error: "unauthorized" }, 401)); // our server's body, so it would count (D-339)
  await flush();
  await h.auth.settled();
  expect(summary(h)).toEqual(["signedIn", true]);
});

test("281 timely 401 on renewal still ends the session exactly once; other requests keep 401 handling", async () => {
  const h = app({ seed, reply: async () => jsonResponse({ error: "unauthorized" }, 401) });
  const states: string[] = [];
  h.auth.subscribe(() => states.push(h.auth.getView().state.kind));
  await h.auth.load();
  await flush();
  await h.auth.settled();
  expect(states.filter((s) => s === "signedOut")).toHaveLength(1);
  expect(h.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT });
  expect(h.storage.data.has(KEY)).toBe(false);

  const h2 = app({ seed, reply: async (r) => (r.url.endsWith("/v1/session/renew") ? offline() : jsonResponse({ error: "unauthorized" }, 401)) });
  await h2.auth.load();
  await flush();
  await expect(h2.client.listFriends()).rejects.toMatchObject({ status: 401 });
  await flush();
  await h2.auth.settled();
  expect(h2.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT });
});

// D-330 changes D-294: an hour on the phone's date now counts, so the step one hour forward allows one more attempt.
test("245 hour-sized wall-clock corrections with no elapsed monotonic time: only the step forward adds an attempt", async () => {
  const h = app({ seed, reply: async () => jsonResponse({ expiresAt: seed.expiresAt }, 200) }); // the hour applies (D-339)
  await h.auth.load();
  await flush();
  const attempts: number[] = [];
  for (const jump of [-HOUR, 0, HOUR, -HOUR, 0]) {
    h.clock.nowMs = BASE + jump;
    h.auth.onForeground();
    await flush();
    attempts.push(h.renewals());
  }
  expect(attempts).toEqual([1, 1, 2, 2, 2]);
  // With the date behind the last attempt an elapsed hour still counts: a rule that reads the date alone fails here.
  h.clock.nowMs = BASE - HOUR;
  h.clock.monotonicMs = HOUR;
  h.auth.onForeground();
  await flush();
  expect(h.renewals()).toBe(3);
});

test("282 a retry from a loading subscriber shares the ongoing read", async () => {
  const h = app({ seed, reply: offline });
  let nested: Promise<void> | undefined;
  let once = true;
  h.auth.subscribe(() => {
    if (once) {
      once = false;
      nested = h.auth.load();
    }
  });
  const initial = h.auth.load();
  await Promise.all([initial, nested]);
  await flush();
  expect(h.storage.log.filter((x) => x === `get ${KEY}`)).toHaveLength(1);
});

test("282 a retry requested synchronously on storageError actually retries", async () => {
  const h = app({ seed, reply: offline });
  const first = deferred<void>();
  h.storage.gates.set(`get ${KEY}`, first.promise);
  let retry: Promise<void> | undefined;
  h.auth.subscribe(() => {
    if (!retry && h.auth.getView().state.kind === "storageError") retry = h.auth.load();
  });
  const initial = h.auth.load();
  await flush();
  expect(h.storage.log).toContain(`get ${KEY}`);
  first.reject(new Error("read failed"));
  await initial;
  expect(retry).toBeDefined();
  await retry;
  await flush();
  expect([h.storage.log.filter((x) => x === `get ${KEY}`).length, ...summary(h)]).toEqual([2, "signedIn", true]);
});

// 481 (T-033 S3c): a registration cannot start while the saved sign-in is still being read, so it no longer
// supersedes that read. These held the opposite; the read now decides alone, and no registration request goes out.
test.each(["resolve", "reject"] as const)("284 a registration asked for during a slow read does nothing (%s)", async (outcome) => {
  const h = app({ seed, reply: offline });
  const gate = deferred<void>();
  h.storage.gates.set(`get ${KEY}`, gate.promise);
  const pending = h.auth.load();
  await flush();
  expect(h.storage.log).toContain(`get ${KEY}`);
  await h.auth.register(REGISTER_FORM);
  if (outcome === "resolve") gate.resolve();
  else gate.reject(new Error("storage"));
  await pending;
  await h.auth.settled();
  expect(h.auth.getView().state.kind).toBe(outcome === "resolve" ? "signedIn" : "storageError");
  expect(h.auth.token()).toBe(outcome === "resolve" ? seed.sessionToken : null);
  expect(h.sent.filter((r) => r.url.endsWith("/v1/accounts"))).toHaveLength(0);
  expect((JSON.parse(h.storage.data.get(KEY)!) as { accountId: string }).accountId).toBe(seed.accountId);
});

test("284 sign-out inside restore hook prevents publishing the old view", async () => {
  const h = app({ seed, reply: offline });
  const opened = h.owner.opened.bind(h.owner);
  let out: Promise<void> | undefined;
  h.owner.opened = (s) => {
    opened(s);
    out = h.auth.signOut();
  };
  const published: string[] = [];
  h.auth.subscribe(() => published.push(h.auth.getView().state.kind));
  await h.auth.load();
  await out;
  expect(published).not.toContain("signedIn");
  expect(h.renewals()).toBe(0);
  expect(summary(h)).toEqual(["signedOut", false]);
});

test("284 sign-out before load completes: failed read cannot interrupt erase", async () => {
  const h = app({ seed, reply: offline });
  const read = deferred<void>();
  const erase = deferred<void>();
  h.storage.gates.set(`get ${KEY}`, read.promise);
  h.storage.gates.set(`delete ${KEY}`, erase.promise);
  const load = h.auth.load();
  await flush();
  expect(h.storage.log).toContain(`get ${KEY}`);
  const out = h.auth.signOut();
  read.reject(new Error("read failed"));
  await load;
  await flush();
  const interim = h.auth.getView().state.kind;
  erase.resolve();
  await out;
  expect([interim, ...summary(h)]).toEqual(["signingOut", "signedOut", false]);
});

test("284 SessionStore.load started before save(B) does not overwrite live", async () => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(seed) });
  const gate = deferred<void>();
  const origGet = storage.getItem;
  storage.getItem = async (key) => {
    if (key === KEY) await gate.promise;
    return origGet(key);
  };
  const store = new SessionStore(storage, () => INSTALL_ID);
  const read = store.load();
  await flush();
  const saved = store.save(sessionOf("B"));
  gate.resolve();
  await expect(read).resolves.toBeNull();
  await saved;
  expect((JSON.parse(storage.data.get(KEY)!) as { accountId: string }).accountId).toBe(sessionOf("B").accountId);
});

test("285 P4 ordering after a completed load followed by another load while renewal is pending", async () => {
  const late = deferred<Response>();
  let count = 0;
  const fresh = iso(BASE + 30 * DAY);
  const h = app({ seed, reply: async () => (++count === 1 ? late.promise : jsonResponse({ expiresAt: fresh }, 200)) });
  await h.auth.load();
  await flush();
  await h.auth.load();
  await flush();
  expect(h.renewals()).toBe(2);
  late.resolve(jsonResponse({ expiresAt: iso(BASE + 29 * DAY) }, 200));
  await flush();
  await h.auth.settled();
  const state = h.auth.getView().state;
  if (state.kind !== "signedIn") throw new Error(`expected signedIn, got ${state.kind}`);
  expect(state.session.expiresAt).toBe(fresh);
  expect((JSON.parse(h.storage.data.get(KEY)!) as { expiresAt: string }).expiresAt).toBe(fresh);
});

it("261 G1 a restore that FAILS after sign-out started does not show the storage error (epoch check in catch)", async () => {
  const h = app({ seed: sessionOf("A") });
  const read = deferred<never>();
  h.store.load = () => read.promise;
  const restoring = h.auth.load();
  const erase = deferred<void>();
  h.storage.gates.set(`delete ${KEY}`, erase.promise);
  const out = h.auth.signOut();
  read.reject(new Error("keystore"));
  await restoring;
  expect(h.auth.getView().state.kind).toBe("signingOut");
  erase.resolve();
  await out;
  expect(h.auth.getView().state.kind).toBe("signedOut");
});

// 481 (T-033 S3c): held the opposite, that a sign-in during a restore wins. There is no such sign-in any more.
it("261 G2 a sign-in asked for while a restore is reading does nothing, and the restore decides", async () => {
  const h = app({ seed: sessionOf("A") });
  const read = deferred<void>();
  h.storage.gates.set(`get ${KEY}`, read.promise);
  const restoring = h.auth.load();
  await flush();
  await h.auth.register(REGISTER_FORM);
  expect(h.auth.token()).toBeNull();
  read.resolve();
  await restoring;
  await h.auth.settled();
  expect(h.auth.token()).toBe(sessionOf("A").sessionToken);
  expect(JSON.parse(h.storage.data.get(KEY)!)).toEqual(sessionOf("A"));
});
