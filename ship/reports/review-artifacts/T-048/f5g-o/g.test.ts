// Review only (F5g, O): is there an order in which one accepted report is thanked by nobody? A report runs out of time, is sent
// again from its own form, something happens, the first one's 204 comes, the second attempt gets 500.
import { action, begin, CARD, deferred, end, field, FIRST, FRIEND, ME, press, REPORT, type Mounted, type Phone } from "./saved/remount"; // first: one React for all
import { makeCall } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { bar, boxOf, broken, cover, lift, ok, seenNow, watchThanks } from "./hand";
import { phoneApp } from "./saved/remount";

afterEach(() => end());
const EVENT = "evt_HHHHHHHHHHHHHHHHHHHHHH";
const has = (app: Mounted, label: string) => action(app, label) !== undefined;
type Out = { deferred: ReturnType<typeof deferred<Response>>[]; q: Phone; said: () => number; under: () => number; bodies: () => number };

async function resent(os: "ios" | "android", place: "chat" | "profile", words: string): Promise<Out> {
  const ears = watchThanks(os);
  const q = await phoneApp();
  const posts: ReturnType<typeof deferred<Response>>[] = [];
  q.answers.set(REPORT, () => { const post = deferred<Response>(); posts.push(post); return post.promise; });
  if (place === "chat") { await q.chat(); await press(q.app, "Report message"); }
  else { await q.browse(); await q.visit(CARD.handle); await press(q.app, "Report"); }
  await press(q.app, "Harassment");
  if (words !== "") { field(q.app).onChangeText!(words); await q.app.pass(); }
  await press(q.app, "Send report");
  await q.app.pass(31000);
  await press(q.app, "Send report");
  expect([posts.length, ears.said()]).toEqual([2, 0]);
  return { deferred: posts, q, said: ears.said, under: ears.underCover, bodies: () => posts.length };
}
const first = async (t: Out) => { t.deferred[0]!.resolve(ok()); await t.q.app.pass(); };
const second = async (t: Out) => { t.deferred[1]!.resolve(broken()); await t.q.app.pass(); };
const leave = async (t: Out) => { await t.q.app.pass(1000); if (!has(t.q.app, "Report message") && has(t.q.app, "Back")) await press(t.q.app, "Back"); await t.q.app.pass(1000); };

const ORDERS: Record<string, (t: Out) => Promise<void>> = {
  "barred, 204, lifted, 500": async (t) => { await bar(t.q, t.q.app); await first(t); await lift(t.q, t.q.app); await second(t); },
  "barred, 204, 500, lifted": async (t) => { await bar(t.q, t.q.app); await first(t); await second(t); await lift(t.q, t.q.app); },
  "barred, lifted, 204, 500": async (t) => { await bar(t.q, t.q.app); await lift(t.q, t.q.app); await first(t); await second(t); },
  "204, barred, 500, lifted": async (t) => { await first(t); await bar(t.q, t.q.app); await second(t); await lift(t.q, t.q.app); },
  "left, 204, 500": async (t) => { await press(t.q.app, "Back"); await first(t); await second(t); },
  "cover, 204, 500, cover gone": async (t) => { await cover(t.q, t.q.app); await first(t); await second(t); await press(t.q.app, "Not now"); },
  "cover, 204, cover gone, 500": async (t) => { await cover(t.q, t.q.app); await first(t); await press(t.q.app, "Not now"); await second(t); },
  "other reason, 204, 500": async (t) => { await press(t.q.app, "Hate"); await first(t); await second(t); },
  "a call rings, 204, 500, call gone": async (t) => {
    const now = Date.now();
    const call = makeCall({ caller: FRIEND as never, callee: ME, createdAt: new Date(now).toISOString(), ringExpiresAt: new Date(now + 60_000).toISOString() });
    const bus = t.q.owner.scopes.current()!.bus;
    bus.publish({ v: 1, eventId: EVENT, type: "call.ringing", call } as never);
    await t.q.app.pass();
    await first(t); await second(t);
    expect(t.said()).toBe(0);
    bus.publish({ v: 1, eventId: EVENT, type: "call.cancelled", callId: call.id } as never);
    await t.q.app.pass(1000);
    for (const label of ["Close", "Dismiss", "OK"]) if (has(t.q.app, label)) await press(t.q.app, label);
    await t.q.app.pass(5000);
  },
  "Block question open, 204, 500, go back": async (t) => { await press(t.q.app, "Block"); await first(t); await second(t); if (has(t.q.app, "Go back")) await press(t.q.app, "Go back"); },
  "Block question open, 204, go back, 500": async (t) => { await press(t.q.app, "Block"); await first(t); await press(t.q.app, "Go back"); await second(t); },
};
for (const os of ["ios", "android"] as const) for (const place of ["chat", "profile"] as const) for (const words of ["", "he wrote this"])
  for (const [name, run] of Object.entries(ORDERS)) test(`G1 ${os} ${place} words '${words}': ${name}`, async () => {
    begin(os);
    const t = await resent(os, place, words);
    await run(t);
    await leave(t);
    const out = { said: t.said(), under: t.under(), waits: boxOf(t.q).getWaitingThanks(), unsent: boxOf(t.q).getSnapshot().length };
    console.log("G1", os, place, JSON.stringify(words), name, JSON.stringify(out));
    t.q.app.unmount();
    expect([out.said, out.under, out.unsent]).toEqual([1, 0, 0]);
  });

for (const which of [0, 1]) for (const os of ["ios", "android"] as const) test(`G2 ${os}: left, form open for message ${which + 1}, 204, 500, left`, async () => {
  begin(os);
  const t = await resent(os, "chat", "");
  await press(t.q.app, "Back");
  await press(t.q.app, "Report message", which);
  await first(t);
  const beside = t.said();
  await second(t);
  const failed = t.said();
  await leave(t);
  console.log("G2", os, which, JSON.stringify([beside, failed, t.said()]));
  t.q.app.unmount();
  expect(t.said()).toBe(1);
});

// The rest of a success: words typed since stay and can be sent; the box is empty; the message counts as reported.
for (const place of ["chat", "profile"] as const) for (const answer of ["500", "timeout"] as const) test(`G3 ${place} ${answer}: words typed after the wordless report went out are kept and can be sent`, async () => {
  begin("ios");
  const t = await resent("ios", place, "");
  field(t.q.app).onChangeText!("new words"); await t.q.app.pass();
  await first(t);
  if (answer === "500") await second(t); else await t.q.app.pass(31000);
  const kept = field(t.q.app).value;
  await press(t.q.app, "Send report");
  console.log("G3", place, answer, JSON.stringify([kept, t.bodies(), t.said()]));
  expect([kept, t.bodies(), t.said()]).toEqual(["new words", 3, 1]);
  t.q.app.unmount();
});
test.each(["", "he wrote this"])("G4 words '%s': after an inherited success the message counts as reported, the words are gone, Send is off", async (words) => {
  begin("ios");
  const t = await resent("ios", "chat", words);
  await first(t); await second(t);
  expect(field(t.q.app).value).toBe("");
  await press(t.q.app, "Send report").catch(() => undefined);
  expect(t.bodies()).toBe(2);
  await press(t.q.app, "Back");
  await press(t.q.app, "Report message");
  await press(t.q.app, "Block");
  expect(t.q.app.text()).toContain("You won't see or reach each other");
  expect(t.q.app.text()).not.toContain(FIRST);
  expect(boxOf(t.q).getSnapshot()).toEqual([]);
  t.q.app.unmount();
});
void seenNow;
