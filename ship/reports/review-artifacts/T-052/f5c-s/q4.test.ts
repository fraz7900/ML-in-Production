// Review only (F5b, O): covers over an open form (late and in time), two persons in the friend memory, and what the surviving faults would do.
import { action, begin, CARD, CARD2, deferred, ears, end, field, FIRST, FRIEND, jsonResponse, LIST, live, ME, OTHER, phoneApp, press, REPORT, request, SEND, THANKS, WARNING, type Phone } from "./o/phone";
afterEach(() => end());
const ok = () => new Response(null, { status: 204 });
async function cover(q: Phone) {
  const was = q.answers.get("GET /v1/friendships")!;
  q.answers.set("GET /v1/friendships", () => jsonResponse({ error: "client_too_old" }, 403));
  await q.owner.api.listFriends().catch(() => undefined); await q.app.pass(); q.answers.set("GET /v1/friendships", was);
  return action(q.app, "Not now") !== undefined;
}
for (const os of ["ios", "android"] as const) for (const how of ["late, failed line up", "late, form opened again", "in time"] as const) test(`Q4a ${os} ${how}`, async () => {
  begin(os); const e = ears(); const from = e.times(THANKS); const said = () => e.times(THANKS) - from; const q = await phoneApp(); const post = deferred<Response>(); q.answers.set(REPORT, () => post.promise);
  // Reachable live lines: Android reads one aloud only if it is filled while it can be reached.
  const reach = () => live(q.app).filter((w) => w.includes(THANKS)).length; const all = () => live(q.app, true).filter((w) => w.includes(THANKS)).length;
  await q.chat(); await press(q.app, "Report message", 0); field(q.app).onChangeText!("words"); await q.app.pass(); await press(q.app, "Hate"); await press(q.app, "Send report");
  if (how === "late, failed line up") await q.app.pass(31000);
  if (how === "late, form opened again") { await press(q.app, "Back"); await press(q.app, "Report message", 0); }
  const covered = await cover(q); post.resolve(ok()); await q.app.pass(); const under = [said(), reach(), all()];
  await press(q.app, "Not now"); const after = [said(), reach(), all()]; await q.app.pass(5000); if (action(q.app, "Back")) await press(q.app, "Back"); const left = [said(), reach(), all()];
  console.log("Q4a", os, how, JSON.stringify({ covered, under, after, left })); q.app.unmount();
});
test("Q4b two persons: a chat is named only for the friend", async () => {
  begin("android"); const q = await phoneApp(); const out: Record<string, unknown> = {};
  const ask = async () => { await press(q.app, "Block"); const a = [q.app.text().includes(WARNING), q.offered(), /already connected|already asked|You've sent/.exec(q.app.text())?.[0] ?? "-"]; await press(q.app, "Go back"); return a; };
  q.data(LIST, { items: [request(FRIEND, ME, "accepted")] }); await q.browse(); await q.visit(); out.friend = await ask(); await press(q.app, "Back");
  const slow = deferred<Response>(); q.answers.set(LIST, () => slow.promise); await q.visit("slow_hare"); out.otherSlow = await ask(); await press(q.app, "Back");
  await q.visit(); out.friendSlow = await ask(); slow.resolve(jsonResponse({ items: [] })); await q.app.pass(); out.friendEnded = await ask(); await press(q.app, "Back");
  q.data(LIST, { items: [request(OTHER, ME, "accepted"), request(FRIEND, ME, "accepted")] }); await q.visit("slow_hare"); out.otherFriend = await ask(); await press(q.app, "Back");
  q.answers.set(LIST, () => jsonResponse({ error: "internal" }, 500)); await q.visit(); out.failed = await ask(); console.log("Q4b", JSON.stringify(out)); q.app.unmount();
});
test("Q4c lines: sent then accepted; send failed then accepted; asked then withdrawn", async () => {
  begin("android"); const q = await phoneApp(); const out: Record<string, unknown> = {}; const look = () => live(q.app).filter((w) => w !== "").join(" / ");
  q.data(LIST, { items: [request(ME, FRIEND)] }); await q.browse(); await q.visit(); out.sent = look(); q.data(LIST, { items: [request(ME, FRIEND, "accepted")] }); await q.online(); out.sentAccepted = look(); await press(q.app, "Back");
  q.data(LIST, { items: [] }); await q.visit("slow_hare"); q.answers.set(SEND, () => jsonResponse({ error: "internal" }, 500)); await press(q.app, "Send friend request"); out.failed = look();
  q.data(LIST, { items: [request(OTHER, ME, "accepted")] }); await q.online(); out.failedAccepted = look(); await press(q.app, "Back");
  q.data(LIST, { items: [request(FRIEND, ME)] }); await q.visit(); out.asks = look(); q.data(LIST, { items: [] }); await q.online(); out.withdrawn = [look(), q.offered()];
  console.log("Q4c", JSON.stringify(out)); q.app.unmount();
});
void CARD; void CARD2; void FIRST;
