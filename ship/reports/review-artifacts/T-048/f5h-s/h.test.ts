// Review only (F5g, O): the report form on a call's own screen. Timed out, sent again, the first one's 204, the second gets 500.
import { action, begin, deferred, end, field, FRIEND, ME, phoneApp, press, REPORT } from "./saved/remount"; // first: one React for all
import { makeCall } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { boxOf, broken, ok, watchThanks } from "./hand";

afterEach(() => end());
const EVENT = "evt_HHHHHHHHHHHHHHHHHHHHHH";
for (const os of ["ios", "android"] as const) for (const words of ["", "he wrote this"]) for (const gone of ["never", "before the 204", "between"] as const)
  test(`H1 ${os} words '${words}', call cancelled ${gone}`, async () => {
    begin(os);
    const ears = watchThanks(os);
    const q = await phoneApp();
    await q.chat();
    const posts: ReturnType<typeof deferred<Response>>[] = [];
    q.answers.set(REPORT, () => { const post = deferred<Response>(); posts.push(post); return post.promise; });
    const now = Date.now();
    const call = makeCall({ caller: FRIEND as never, callee: ME, createdAt: new Date(now).toISOString(), ringExpiresAt: new Date(now + 60_000).toISOString() });
    const bus = q.owner.scopes.current()!.bus;
    bus.publish({ v: 1, eventId: EVENT, type: "call.ringing", call } as never);
    await q.app.pass(1000);
    const cancel = async () => { bus.publish({ v: 1, eventId: EVENT, type: "call.cancelled", callId: call.id } as never); await q.app.pass(1000); };
    await press(q.app, "Report");
    await press(q.app, "Harassment");
    if (words !== "") { field(q.app).onChangeText!(words); await q.app.pass(); }
    await press(q.app, "Send report");
    await q.app.pass(31000);
    await press(q.app, "Send report");
    expect(posts).toHaveLength(2);
    if (gone === "before the 204") await cancel();
    posts[0]!.resolve(ok()); await q.app.pass();
    const at = ears.said();
    if (gone === "between") await cancel();
    posts[1]!.resolve(broken()); await q.app.pass(1000);
    if (gone === "never") await cancel();
    for (const label of ["Close", "Dismiss", "OK"]) if (action(q.app, label) !== undefined) await press(q.app, label);
    await q.app.pass(5000);
    console.log("H1", os, JSON.stringify(words), gone, JSON.stringify({ at, said: ears.said(), under: ears.underCover(), unsent: boxOf(q).getSnapshot().length, text: q.app.text().slice(0, 60) }));
    expect(ears.said()).toBe(1);
    q.app.unmount();
  });
