// Review only (F5b, O): is a thanks that was said said once more when the person leaves the chat or changes the tab?
import { begin, CARD, deferred, ears, end, live, phoneApp, press, REPORT, THANKS } from "./o/phone";
afterEach(() => end());
const answers = () => new Response(null, { status: 204 });
async function start(os: "ios" | "android") {
  begin(os); const e = ears(); const from = e.times(THANKS); const q = await phoneApp(); const outs: ReturnType<typeof deferred<Response>>[] = [];
  q.answers.set(REPORT, () => { const d = deferred<Response>(); outs.push(d); return d.promise; });
  return { q, outs, said: () => e.times(THANKS) - from, drawn: () => live(q.app).filter((w) => w.includes(THANKS)).length };
}
for (const os of ["ios", "android"] as const) for (const other of ["none", "form"] as const) for (const wait of [0, 31000]) test(`Q3 ${os} other=${other} wait=${wait}`, async () => {
  const { q, outs, said, drawn } = await start(os); const out: unknown[] = [];
  const look = (w: string) => out.push(`${w}: said ${said()} drawn ${drawn()}`);
  await q.chat(); await press(q.app, "Report message", 0); await press(q.app, "Hate"); await press(q.app, "Send report"); await press(q.app, "Back");
  if (other === "form") await press(q.app, "Report message", 1);
  outs[0]!.resolve(answers()); await q.app.pass(0); look("answer");
  if (other === "form") { await press(q.app, "Back"); look("form left"); }
  await q.app.pass(wait); look("waited"); await press(q.app, "Back"); look("chat left");
  await press(q.app, "Find friends"); look("tab"); await press(q.app, "Friends"); await q.tile(CARD.handle); look("chat again");
  console.log("Q3", os, other, wait, JSON.stringify(out)); q.app.unmount();
});
