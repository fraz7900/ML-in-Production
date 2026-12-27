// Review only (F5h, O): receipts that come while no app screen listens, and what lies around them, through the real AppRoot.
import { action, begin, CARD, deferred, end, field, FRIEND, ME, phoneApp, press, REPORT } from "./saved/remount"; // first: one React for all
import { makeCall } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { bar, boxOf, broken, cover, lift, ok, seenNow, watchThanks } from "./hand";

afterEach(() => end());
const EVENT = "evt_HHHHHHHHHHHHHHHHHHHHHH";
const NEXT = ("acct_" + "N".repeat(22)) as never;

type Place = "chat" | "profile" | "call";
async function open(os: "ios" | "android", place: Place, words: string) {
  begin(os);
  const ears = watchThanks(os);
  const q = await phoneApp();
  const app = q.app;
  let callId: unknown = null;
  const posts: ReturnType<typeof deferred<Response>>[] = [];
  q.answers.set(REPORT, () => { const post = deferred<Response>(); posts.push(post); return post.promise; });
  if (place === "profile") { await q.browse(); await q.visit(CARD.handle); await press(app, "Report"); }
  else {
    await q.chat();
    if (place === "chat") await press(app, "Report message");
    else {
      const now = Date.now();
      const call = makeCall({ caller: FRIEND as never, callee: ME, createdAt: new Date(now).toISOString(), ringExpiresAt: new Date(now + 60_000).toISOString() });
      callId = call.id;
      q.owner.scopes.current()!.bus.publish({ v: 1, eventId: EVENT, type: "call.ringing", call } as never);
      await app.pass(1000);
      await press(app, "Report");
    }
  }
  await press(app, "Harassment");
  if (words !== "") { field(app).onChangeText!(words); await app.pass(); }
  await press(app, "Send report");
  expect(posts).toHaveLength(1);
  const box = boxOf(q);
  const answer = async (i: number, response: Response) => { posts[i]!.resolve(response); await app.pass(); };
  const again = async () => { await app.pass(31000); await press(app, "Send report"); expect(posts).toHaveLength(2); };
  const viaBox = async () => { await press(app, "Back"); await app.pass(31000); await press(app, "Try again"); expect(posts).toHaveLength(2); };
  return { q, app, ears, callId, posts, box, answer, again, viaBox, bar: () => bar(q, app), lift: () => lift(q, app) };
}
type T = Awaited<ReturnType<typeof open>>;
const quiet = (t: T) => { expect([t.ears.said(), seenNow(t.app)]).toEqual([0, false]); };

const ORDERS: Record<string, { places: readonly Place[]; run: (t: T) => Promise<void>; want?: number }> = {
  "one attempt: barred, 204 in time, lifted": { places: ["chat", "profile", "call"], run: async (t) => { await t.bar(); await t.answer(0, ok()); quiet(t); await t.lift(); } },
  "one attempt: barred, out of time, late 204, lifted": { places: ["chat", "profile", "call"], run: async (t) => { await t.bar(); await t.app.pass(31000); await t.answer(0, ok()); quiet(t); await t.lift(); } },
  "one attempt: barred, out of time, lifted, late 204": { places: ["chat", "profile", "call"], run: async (t) => { await t.bar(); await t.app.pass(31000); await t.lift(); await t.answer(0, ok()); } },
  "two attempts: barred, 204, lifted, 500": { places: ["call"], run: async (t) => { await t.again(); await t.bar(); await t.answer(0, ok()); quiet(t); await t.lift(); await t.answer(1, broken()); } },
  "box: barred, second 204, lifted, first 500": { places: ["chat", "profile"], run: async (t) => { await t.viaBox(); await t.bar(); await t.answer(1, ok()); quiet(t); await t.lift(); await t.answer(0, broken()); } },
  "box: barred, first 204, 500, lifted": { places: ["chat", "profile"], run: async (t) => { await t.viaBox(); await t.bar(); await t.answer(0, ok()); await t.answer(1, broken()); quiet(t); await t.lift(); } },
  "box: barred, first 204, lifted, second out of time": { places: ["chat", "profile"], run: async (t) => { await t.viaBox(); await t.bar(); await t.answer(0, ok()); quiet(t); await t.lift(); await t.app.pass(31000); } },
  "barred twice: 204, lifted, barred, 500, lifted": { places: ["chat", "profile"], run: async (t) => { await t.again(); await t.bar(); await t.answer(0, ok()); await t.lift(); await t.bar(); await t.answer(1, broken()); await t.lift(); } },
  "cover, 204, barred, lifted, cover gone, 500": { places: ["chat", "profile"], run: async (t) => { await t.again(); await cover(t.q, t.app); await t.answer(0, ok()); quiet(t); await t.bar(); quiet(t); await t.lift(); if (action(t.app, "Not now")) { quiet(t); await press(t.app, "Not now"); } await t.answer(1, broken()); } },
  "barred, 204, lifted, app built again, 500": { places: ["chat"], run: async (t) => { await t.again(); await t.bar(); await t.answer(0, ok()); await t.lift(); t.app.unmount(); const next = t.q.rebuild(); await next.pass(1000); await t.answer(1, broken()).catch(() => undefined); await next.pass(1000); next.unmount(); } },
  "form claimed it, barred, lifted, form opened again, 500": { places: ["chat"], run: async (t) => { await t.again(); await t.answer(0, ok()); await t.bar(); await t.lift(); await t.q.tile(CARD.handle); await press(t.app, "Report message"); await t.answer(1, broken()); } },
  "barred, 204, lifted, same form opened at once, 500": { places: ["chat"], run: async (t) => { await t.again(); await t.bar(); await t.answer(0, ok()); await t.lift(); await t.q.tile(CARD.handle); await press(t.app, "Report message"); await t.answer(1, broken()); await press(t.app, "Back"); } },
  "no suspension: call gone and closed, 204 in time": { places: ["call"], run: async (t) => {
    t.q.owner.scopes.current()!.bus.publish({ v: 1, eventId: EVENT, type: "call.cancelled", callId: t.callId } as never);
    await t.app.pass(1000);
    for (const label of ["Close", "Dismiss", "OK"]) if (action(t.app, label) !== undefined) await press(t.app, label);
    expect(action(t.app, "Send report")).toBeUndefined();
    await t.answer(0, ok()); } },
};
for (const os of ["ios", "android"] as const) for (const [name, { places, run, want = 1 }] of Object.entries(ORDERS)) for (const place of places) for (const words of ["", "he wrote this"])
  test(`N1 ${os} ${place} words '${words}': ${name}`, async () => {
    const t = await open(os, place, words);
    await run(t);
    await t.app.pass(3000).catch(() => undefined);
    const out = [t.ears.said(), t.ears.underCover(), t.box.getSnapshot().length, t.box.getReportOnWay()];
    console.log("N1", os, place, JSON.stringify(words), name, JSON.stringify(out), JSON.stringify(t.box.getWaitingThanks()));
    expect(out).toEqual([want, 0, 0, false]);
    try { t.app.unmount(); } catch { /* already gone */ }
  });

// Two real 204s: one or two, never none, never three.
for (const os of ["ios", "android"] as const) for (const place of ["chat", "profile"] as const) test(`N2 ${os} ${place}: barred, 204, lifted, 204`, async () => {
  const t = await open(os, place, "");
  await t.again(); await t.bar(); await t.answer(0, ok()); await t.lift(); await t.answer(1, ok()); await t.app.pass(3000);
  console.log("N2", os, place, t.ears.said());
  expect([1, 2]).toContain(t.ears.said());
  t.app.unmount();
});

// Sign-out from the suspended notice with a thanks waiting, then the next person signs in on the same phone.
const FORM = { handle: "next_one", declaredAdult: true, acceptedTerms: true } as never;
for (const os of ["ios", "android"] as const) for (const late of ["204 before sign-out", "204 after sign-out", "204 after the next sign-in"] as const)
  test(`N3 ${os}: ${late}: nothing is said to the next person`, async () => {
    const t = await open(os, "chat", "he wrote this");
    await t.again();
    await t.bar();
    const old = t.box;
    if (late === "204 before sign-out") { await t.answer(0, ok()); }
    void t.q.owner.auth.signOut();
    await t.app.pass(1000);
    expect(t.q.owner.scopes.current()).toBeNull();
    if (late === "204 after sign-out") await t.answer(0, ok());
    t.q.data("GET /v1/account/status", { status: "active" });
    t.q.data("GET /v1/me/profile", { ...CARD, accountId: NEXT, handle: "next_one" });
    void t.q.owner.auth.register(FORM);
    await t.app.pass(1000);
    const scope = t.q.owner.scopes.current();
    expect(scope).not.toBeNull();
    const fresh = boxOf(t.q);
    expect(fresh).not.toBe(old);
    if (late === "204 after the next sign-in") await t.answer(0, ok());
    await t.answer(1, broken());
    await t.app.pass(3000);
    expect(action(t.app, "Settings")).toBeDefined();
    expect([t.ears.said(), seenNow(t.app), old.getWaitingThanks(), fresh.getWaitingThanks(), fresh.getSnapshot().length]).toEqual([0, false, null, null, 0]);
    t.app.unmount();
  });
