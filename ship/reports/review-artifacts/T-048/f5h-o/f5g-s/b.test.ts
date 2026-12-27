// Review only (F5f, O): a call's screen over the bare screens; the ring and the answer in one tick; the call's own report form.
import { action, begin, deferred, end, FRIEND, jsonResponse, ME, press, type Mounted, type Phone } from "./saved/remount"; // first: one React for all
import { makeCall } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { broken, ok, PROFILE, seenNow, sendAndBack, start } from "./hand";

afterEach(() => end());
const BOTH = ["ios", "android"] as const;
const EVENT = "evt_HHHHHHHHHHHHHHHHHHHHHH";
const ring = (q: Phone) => {
  const now = Date.now();
  const call = makeCall({ caller: FRIEND as never, callee: ME, createdAt: new Date(now).toISOString(), ringExpiresAt: new Date(now + 60_000).toISOString() });
  q.owner.scopes.current()!.bus.publish({ v: 1, eventId: EVENT, type: "call.ringing", call } as never);
  return call;
};
const gone = (q: Phone, callId: string) => q.owner.scopes.current()!.bus.publish({ v: 1, eventId: EVENT, type: "call.cancelled", callId } as never);
/** Ends the call's screen, whatever it offers. */
async function closeCall(q: Phone, app: Mounted, callId: string) {
  gone(q, callId);
  await app.pass(1000);
  for (const label of ["Close", "Dismiss", "OK", "Decline"]) if (action(app, label) !== undefined) await press(app, label);
  await app.pass(5000);
}

for (const os of BOTH) for (const mode of ["held", "broken", "missing", "chat"] as const) {
  test(`B1 ${os} ${mode}: a ringing call lies over it, the answer comes beneath, the call ends`, async () => {
    begin(os);
    const { ears, q } = await start(os);
    const post = await sendAndBack(q, q.app);
    const good = q.answers.get(PROFILE)!;
    const held = deferred<Response>();
    let app = q.app;
    if (mode !== "chat") {
      q.answers.set(PROFILE, mode === "held" ? () => held.promise : mode === "broken" ? broken : () => jsonResponse({ error: "not_found" }, 404));
      q.app.unmount();
      app = q.rebuild();
      await app.pass();
    }
    const call = ring(q);
    await app.pass();
    const up = app.text().slice(0, 90);
    post.resolve(ok());
    await app.pass(2000);
    const under = [ears.said(), ears.underCover(), seenNow(app)];
    await closeCall(q, app, call.id);
    const after = [ears.said(), seenNow(app)];
    if (mode === "held") { held.resolve(await good()); await app.pass(); }
    console.log("B1", os, mode, JSON.stringify({ up, under, after, then: [ears.said(), seenNow(app)], text: app.text().slice(0, 90) }));
    expect([under, after]).toEqual([[0, 0, false], [1, true]]);
    app.unmount();
  });
  test(`B2 ${os} ${mode}: the answer and the ring in one tick, both orders`, async () => {
    begin(os);
    const out: unknown[] = [];
    for (const first of ["answer", "ring"]) {
      const { ears, q } = await start(os);
      const post = await sendAndBack(q, q.app);
      let app = q.app;
      if (mode !== "chat") {
        const held = deferred<Response>();
        q.answers.set(PROFILE, mode === "held" ? () => held.promise : mode === "broken" ? broken : () => jsonResponse({ error: "not_found" }, 404));
        q.app.unmount();
        app = q.rebuild();
        await app.pass();
      }
      const spoken = ears.said();
      let call!: { id: string };
      if (first === "answer") { post.resolve(ok()); for (let i = 0; i < 12; i += 1) await Promise.resolve(); call = ring(q); }
      else { call = ring(q); post.resolve(ok()); }
      await app.pass(2000);
      const under = [ears.said() - spoken, seenNow(app)];
      await closeCall(q, app, call.id);
      out.push({ first, under, underCover: ears.underCover(), after: [ears.said() - spoken, seenNow(app)] });
      app.unmount();
      end();
      begin(os);
    }
    console.log("B2", os, mode, JSON.stringify(out));
  });
}
