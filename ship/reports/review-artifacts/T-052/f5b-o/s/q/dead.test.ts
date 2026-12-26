// Review only: the first 401 of ANY request ends the live part of the sign-in (A7m, 591 and 606). Real app, real React,
// virtual time. After it: an hour with returns, lost sockets and open screens; only the person's own tap may send. Then a
// new sign-in works at once and nothing of the old one touches it.
import { app, fakes, unfake, no, jsonResponse, sessionOf, DEL, Socket, deferred } from "../a10/app";
import { mount } from "../a10/mount";

beforeEach(() => fakes());
afterEach(() => { jest.useRealTimers(); unfake(); });
const settle = async () => { for (let n = 0; n < 5; n += 1) await new Promise((r) => setImmediate(r)); };
const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };
const A = sessionOf("A").sessionToken;
const B = sessionOf("B").sessionToken;
const STATUS = "GET /v1/account/status";
const RENEW = "POST /v1/session/renew";
const FRIENDS = "GET /v1/friendships";

async function begin() {
  Socket.all = [];
  const a = await app();
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  jest.spyOn(Math, "random").mockReturnValue(0.5);
  const s = mount(a.element);
  await step(50);
  const open = Socket.all.at(-1)!; open.open = true; open.onopen?.(); await step(50);
  const go = async (label: string) => { s.tap(label); await step(20); await step(600); };
  const closeSockets = () => { for (const one of Socket.all) if (!one.closed && one.onclose !== null) { const heard = one.onclose; one.onclose = null; heard(); } };
  /** An hour in which nobody taps: returns, closings, late frames. */
  const hour = async () => { for (let n = 0; n < 12; n += 1) { closeSockets(); void a.front(); await step(5 * 60_000); } };
  return { a, s, go, hour, closeSockets };
}
const refuse = () => no(401, "unauthorized");

/** Who hears the 401 first. */
const HEARD = ["status", "renewal", "a list"] as const;
/** Where the deletion stands when it is heard. */
const WHEN = ["no deletion", "sending, then no answer", "unknown"] as const;

test.each(WHEN.flatMap((when) => HEARD.map((heard) => [when, heard] as const)))("%s / %s", async (when, heard) => {
  const t = await begin();
  const { a, s } = t;
  const line = heard === "status" ? STATUS : heard === "renewal" ? RENEW : FRIENDS;
  const ask = () => { if (heard === "status") void a.auth.checkAccount(); else if (heard === "renewal") (a.auth as any).checkSignIn(A); else a.owner.scopes.current()?.api.listFriends().catch(() => undefined); };
  const wait = deferred<Response>();
  if (heard === "renewal") await step(3_700_000); // the hold of an hour after the first renewal
  if (when !== "no deletion") {
    await t.go("Settings"); await t.go("Delete my account");
    if (when === "unknown") {
      a.answers.set(DEL, () => no(503, "internal"));
      await t.go("Delete for good");
      expect(a.auth.getView().deletion).toBe("unknown");
      await step(31_000);
    } else {
      const lost = deferred<Response>();
      let n = 0;
      a.answers.set(DEL, () => ((n += 1) === 1 ? lost.promise : no(503, "internal")));
      await t.go("Delete for good");
      expect(a.auth.getView().deletion).toBe("sending");
      setTimeout(() => lost.resolve(no(503, "internal")), 2_000);
    }
  }
  a.answers.set(line, () => wait.promise);
  const asked = a.count(line);
  ask(); await step(0);
  const out = a.count(line) > asked;
  wait.resolve(refuse()); await step(0);
  const scopeAfter = a.owner.scopes.current() === null;
  await step(5_000);
  const from = a.sent.length; const sockets = Socket.all.length;
  await t.hour();
  const later = { traffic: a.lines(from), sockets: Socket.all.length - sockets };
  const view = a.auth.getView();
  console.log(JSON.stringify({ when, heard, out, scopeAfter, state: view.state.kind, deletion: view.deletion, deletes: a.count(DEL), later, text: s.text().slice(0, 160) }));
  // A new sign-in.
  if (view.state.kind === "signedIn") { if (s.button("Not now") !== undefined) await t.go("Not now"); else { a.auth.forgetDeletion(); await step(100); } }
  expect(a.auth.getView().state.kind).toBe("signedOut");
  for (const l of [STATUS]) a.answers.set(l, () => jsonResponse({ status: "active" }));
  a.answers.set(RENEW, () => jsonResponse({ expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() }));
  a.good(FRIENDS, { items: [] });
  const at = a.sent.length; const old = Socket.all.length;
  await a.auth.register({ handle: "new_me", isAdult: true, acceptedTerms: true, adult: true, terms: true, declaredAdult: true } as never).catch(() => undefined);
  await step(100);
  if (a.auth.getView().state.kind !== "signedIn") console.log("REGISTER", JSON.stringify(a.auth.getView()));
  t.closeSockets(); await step(20_000);
  const tokens = [...new Set(a.sent.slice(at).map((one) => one.token))];
  const socketTokens = [...new Set(Socket.all.slice(old).map((one) => one.token))];
  s.render(null);
  expect({ out, scopeAfter, later }).toEqual({ out: true, scopeAfter: true, later: { traffic: [], sockets: 0 } });
  expect(tokens).not.toContain(A); expect(socketTokens).toEqual([B]);
  expect(s.errors).toEqual([]);
});

test("a new sign-in is not touched by the late answers of the former one", async () => {
  const t = await begin();
  const { a, s } = t;
  const late = [STATUS, RENEW, FRIENDS].map((line) => { const one = deferred<Response>(); a.answers.set(line, () => one.promise); return one; });
  void a.auth.checkAccount();
  a.owner.scopes.current()?.api.listFriends().catch(() => undefined);
  await step(0);
  await a.auth.sessionRejected(A); await step(100);
  expect(a.auth.getView().state.kind).toBe("signedOut");
  a.answers.set(STATUS, () => jsonResponse({ status: "active" })); a.good(FRIENDS, { items: [] });
  await a.auth.register({ handle: "new_me", isAdult: true, acceptedTerms: true, adult: true, terms: true, declaredAdult: true } as never).catch(() => undefined);
  await step(100);
  for (const one of late) one.resolve(refuse());
  await step(5_000);
  expect(a.auth.getView().state.kind).toBe("signedIn");
  expect(a.auth.token()).toBe(B);
  expect(a.owner.scopes.current()).not.toBeNull();
  s.render(null);
});
