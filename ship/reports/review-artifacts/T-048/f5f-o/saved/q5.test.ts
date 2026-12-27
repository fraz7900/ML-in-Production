// Review only (F5b, O): by which ways a thanks that was already said is said once more (iOS), and for a report from a profile too.
import { begin, CARD, deferred, ears, end, phoneApp, press, REPORT, THANKS } from "./o/phone";
afterEach(() => end());
test.each(["chat by Back", "list: other tab", "list: open chat", "profile by Back"] as const)("Q5 %s", async (way) => {
  begin("ios"); const e = ears(); const from = e.times(THANKS); const said = () => e.times(THANKS) - from; const q = await phoneApp(); const post = deferred<Response>(); q.answers.set(REPORT, () => post.promise); const out: unknown[] = [];
  if (way === "profile by Back") { await q.browse(); await q.visit(); await press(q.app, "Report"); } else { await q.chat(); await press(q.app, "Report message", 0); }
  await press(q.app, "Hate"); await press(q.app, "Send report"); if (way === "profile by Back") await press(q.app, "Report"); else await press(q.app, "Back");
  if (way.startsWith("list")) await press(q.app, "Back");
  post.resolve(new Response(null, { status: 204 })); await q.app.pass(3000); out.push(["answer", said(), q.app.text().includes(THANKS)]);
  if (way === "list: other tab") await press(q.app, "Requests"); else if (way === "list: open chat") await q.tile(CARD.handle); else await press(q.app, "Back");
  out.push(["moved", said(), q.app.text().includes(THANKS)]); console.log("Q5", way, JSON.stringify(out)); q.app.unmount();
});
