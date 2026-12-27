// Review only (F8, O): a report from a call through the real AppRoot; the panel, the call's layer and the app's line together.
import { action, begin, deferred, end, field, FRIEND, ME, phoneApp, press, REPORT } from "./saved/remount"; // first: one React for all
import { makeCall } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { boxOf, broken, ok, watchThanks } from "./hand";

afterEach(() => end());
const event = (n: string) => "evt_" + n.repeat(22);

async function onCall(os: "ios" | "android", words: string) {
  begin(os);
  const ears = watchThanks(os);
  const q = await phoneApp();
  await q.chat();
  const posts: ReturnType<typeof deferred<Response>>[] = [];
  q.answers.set(REPORT, () => { const post = deferred<Response>(); posts.push(post); return post.promise; });
  const bus = q.owner.scopes.current()!.bus;
  const ring = async (id: string, n: string) => {
    const now = Date.now();
    const call = { ...makeCall({ caller: FRIEND as never, callee: ME, createdAt: new Date(now).toISOString(), ringExpiresAt: new Date(now + 60_000).toISOString() }), id };
    bus.publish({ v: 1, eventId: event(n), type: "call.ringing", call } as never);
    await q.app.pass(1000);
    return id;
  };
  const cancel = async (id: string, n: string) => { bus.publish({ v: 1, eventId: event(n), type: "call.cancelled", callId: id } as never); await q.app.pass(1000); };
  const close = async () => { for (const label of ["Close", "Dismiss", "OK"]) if (action(q.app, label) !== undefined) await press(q.app, label); };
  const first = await ring("call_" + "J".repeat(22), "J");
  await press(q.app, "Report");
  await press(q.app, "Harassment");
  if (words !== "") { field(q.app).onChangeText!(words); await q.app.pass(); }
  await press(q.app, "Send report");
  expect(posts).toHaveLength(1);
  const answer = async (i: number, response: Response) => { posts[i]!.resolve(response); await q.app.pass(); };
  return { q, app: q.app, ears, ring, cancel, close, first, posts, answer, box: boxOf(q) };
}
type T = Awaited<ReturnType<typeof onCall>>;

const ORDERS: Record<string, (t: T) => Promise<void>> = {
  "in time, the form is there, then the call is cancelled and closed": async (t) => { await t.answer(0, ok()); await t.cancel(t.first, "K"); await t.close(); },
  "cancelled, in time on the ended call, then closed": async (t) => { await t.cancel(t.first, "K"); await t.answer(0, ok()); await t.app.pass(1000); await t.close(); },
  "cancelled, closed, in time": async (t) => { await t.cancel(t.first, "K"); await t.close(); await t.answer(0, ok()); },
  "cancelled, closed, in time, then to another place": async (t) => { await t.cancel(t.first, "K"); await t.close(); await t.answer(0, ok()); await t.app.pass(2000); await press(t.app, "Back"); await t.app.pass(1000); },
  "cancelled, closed, the same person rings again, in time, cancelled, closed": async (t) => {
    await t.cancel(t.first, "K"); await t.close();
    const second = await t.ring("call_" + "L".repeat(22), "L");
    await t.answer(0, ok()); await t.app.pass(1000);
    await t.cancel(second, "M"); await t.close();
  },
  "cancelled, closed, out of time, late 204": async (t) => { await t.cancel(t.first, "K"); await t.close(); await t.app.pass(31000); await t.answer(0, ok()); },
  "sent twice, cancelled, closed, first late 204, second 500": async (t) => { await t.app.pass(31000); await press(t.app, "Send report"); await t.cancel(t.first, "K"); await t.close(); await t.answer(0, ok()); await t.answer(1, broken()); },
  "sent twice, cancelled, closed, second in time, first never": async (t) => { await t.app.pass(31000); await press(t.app, "Send report"); await t.cancel(t.first, "K"); await t.close(); await t.answer(1, ok()); },
};
for (const os of ["ios", "android"] as const) for (const [name, run] of Object.entries(ORDERS)) for (const words of ["", "he said this"])
  test(`X1 ${os} words '${words}': ${name}`, async () => {
    const t = await onCall(os, words);
    await run(t);
    await t.app.pass(4000);
    const out = { said: t.ears.said(), fills: t.ears.fills(), spoken: t.ears.spoken(), under: t.ears.underCover(), unsent: t.box.getSnapshot().length, draft: t.box.draftFor(FRIEND as never, "call\0") };
    console.log("X1", os, JSON.stringify(words), name, JSON.stringify(out));
    expect([out.said, out.under, out.unsent, out.draft]).toEqual([1, 0, 0, ""]);
    t.app.unmount();
  });
