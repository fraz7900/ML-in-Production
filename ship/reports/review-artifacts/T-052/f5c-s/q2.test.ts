// Review only (F5b, O): random orders through the real app against a model: one thanks for each accepted report, "do that first" by message.
import { action, begin, CARD, deferred, ears, end, field, FIRST, phoneApp, press, REPORT, THANKS, WARNING, jsonResponse } from "./o/phone";
afterEach(() => end());
const dice = (seed: number) => { let s = seed; return (n: number) => { s = (s * 48271) % 2147483647; return s % n; }; };
type Out = { d: ReturnType<typeof deferred<Response>>; m: string; at: number };

async function walk(seed: number) {
  begin("ios"); const e = ears(); const from = e.times(THANKS); const q = await phoneApp(); const roll = dice(seed * 7919 + 13); const log: string[] = []; const wrong: string[] = [];
  let at: "list" | "chat" | "form" = "list", form = -1, now = 0; const outs: Out[] = []; const accepted = new Set<string>(); let oks = 0, waiting = 0, merged = 0, checks = 0, repeats = 0, unknown = false;
  const posted: string[] = [];
  q.answers.set(REPORT, () => { const d = deferred<Response>(); outs.push({ d, m: String(form), at: now }); posted.push(String(form)); return d.promise; });
  const said = () => e.times(THANKS) - from;
  const pass = async (ms: number) => { now += ms; await q.app.pass(ms); };
  const tap = async (label: string, i = 0) => { now += 1300; await press(q.app, label, i); };
  const flying = (m: number) => outs.some((o) => o.m === String(m) && now - o.at < 30000);
  try {
    await q.chat(); at = "chat";
    for (let k = 0; k < 24; k += 1) {
      const what = roll(12); let did = ""; const before = said(); let hit = 0;
      if (at === "list") { did = "chat"; await q.tile(CARD.handle); now += 650; at = "chat"; }
      else if (at === "chat" && what < 6) { form = roll(3); did = `open${form}`; await tap("Report message", form); at = "form"; }
      else if (at === "chat" && what === 6) { did = "leave"; await tap("Back"); at = "list"; }
      else if (at === "form" && what < 2) { const w = ["", "x", "y"][roll(3)]!; did = `type"${w}"`; field(q.app).onChangeText!(w); await pass(0); }
      else if (at === "form" && what < 5) { const n = posted.length; await tap(roll(2) ? "Hate" : "Harassment"); const b = action(q.app, "Send report"); if (b) await tap("Send report"); did = posted.length > n ? `send${form}` : "nosend"; }
      else if (at === "form" && what < 7) { did = "back"; await tap("Back"); at = "chat"; }
      else if (at === "form" && what === 7) {
        did = `advice${form}`; checks += 1; await tap("Block"); const text = q.app.text(); const has = text.includes(FIRST); const want = !(accepted.has(String(form)) || flying(form));
        if (!text.includes(WARNING) || (!unknown && has !== want)) wrong.push(`${seed}: advice ${has}, wanted ${want}: ${log.join(" ")} ${did}`);
        await tap("Go back");
      } else if (what === 8) { did = "31s"; await pass(31000); }
      else if (what === 9 && action(q.app, "Try again")) { did = "again"; const keep = form; const n = posted.length; await tap("Try again"); if (posted.length > n) { outs.at(-1)!.m = "?"; unknown = true; did = "again!"; } form = keep; }
      else if (outs.length > 0 && what > 9) {
        const o = outs.splice(roll(outs.length), 1)[0]!; const yes = roll(4) > 0; did = `${yes ? "ok" : "no"}${o.m}${now - o.at > 30000 ? "late" : ""}`;
        o.d.resolve(yes ? new Response(null, { status: 204 }) : jsonResponse({ error: "internal" }, 500)); await pass(0);
        if (yes) { oks += 1; hit = 1; accepted.add(o.m); }
      }
      if (did === "") continue;
      log.push(did); const n = said() - before;
      // A receipt is said at once, or waits for the form to go; two that wait are one line (known, reported apart).
      if (hit === 1 && n === 0) { if (waiting > 0) merged += 1; else waiting = 1; }
      else if (hit === 1 && n > 1) wrong.push(`${seed}: said ${n} for one: ${log.join(" ")}`);
      else if (hit === 0 && n > 0) { if (n === 1 && waiting === 1) waiting = 0; else if (n === 1 && (did === "leave" || did === "chat")) repeats += 1; else wrong.push(`${seed}: said again ${n}: ${log.join(" ")}`); }
    }
    if (at === "form") { await tap("Back"); } await pass(1000);
    if (said() !== oks - merged + repeats) wrong.push(`${seed}: accepted ${oks} said ${said()} merged ${merged}: ${log.join(" ")}`);
    return { wrong, log, oks, said: said(), merged, checks, repeats };
  } finally { q.app.unmount(); end(); }
}
test("Q2 random orders", async () => {
  const from = Number(process.env.SEED ?? 1), n = Number(process.env.SEEDS ?? 60); const wrong: string[] = []; const sum = { oks: 0, said: 0, merged: 0, checks: 0, repeats: 0 }; const seen: Record<string, number> = {};
  for (let s = from; s < from + n; s += 1) {
    const r = await walk(s); wrong.push(...r.wrong); sum.repeats += r.repeats;
    sum.oks += r.oks; sum.said += r.said; sum.merged += r.merged; sum.checks += r.checks; for (const l of r.log) { const w = l.replace(/[0-2"xy]+/g, ""); seen[w] = (seen[w] ?? 0) + 1; }
  }
  console.log("Q2", JSON.stringify(sum), JSON.stringify(seen), "wrong", wrong.length, wrong.slice(0, 8).join("\n"));
});
