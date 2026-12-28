// Questions 1, 2, 3: random worlds against the words of the brief, written by me in JavaScript. Two files run it, each with
// its own seed. Then some quiet minutes: is anything late for ever that nothing explains?
// @ts-nocheck
import { makeKit, TABLES, LATE, ROOM } from "./kit.ts";

// `from`: worlds before it are only drawn, not made, so two files can share one row of worlds.
export function worlds(start, count, { from = 0, consentShare = 0.3, heldShare = 0.3 } = {}) {
  const kit = makeKit();
  const { world, sql, tapped, loopOn, pair, request } = kit;
  it(`${count} random worlds from seed ${start}`, async () => {
    let seed = start;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const HOURS = [10, 47, 49, 59, 61, 100, 300, 600, 670, 674, 695, 697, 800];
    const seen = {}, wrong = [], stuck = [], errors = [];
    // Every error that the loop swallows, with its statement.
    const pool = tapped((text, run) => run().catch((error) => { errors.push([error.code ?? error.message, text.slice(0, 90)]); throw error; }));
    for (let n = 0; n < count; n++) {
      errors.length = 0;
      const waiting = rnd() < 0.25, lineAt = waiting ? 100 : 48;
      const pairs = Array.from({ length: 1 + Math.floor(rnd() * 2) }, (_, i) => {
        const side = () => { const state = pick(["open", "open", "open", "barred", "closed", "asked"]); return [state, pick(HOURS)]; };
        const p = { tag: `p${i}`, a: side(), b: side(), removed: rnd() < 0.5 ? pick(HOURS) : null, consent: rnd() < consentShare, calls: [] };
        const live = rnd() < 0.2;
        for (let c = 0; c < Math.floor(rnd() * 3); c++) {
          const held = {};
          for (const t of TABLES) if (rnd() < heldShare) held[t] = pick([5, 50, 70, 5000]);
          p.calls.push({ state: live && c === 0 ? pick(["accepted", "ringing"]) : pick(["ended", "declined", "expired", "cancelled"]), held });
        }
        const ends = [p.removed, ...[p.a, p.b].filter(([s]) => s === "closed" || s === "asked").map(([, h]) => h)].filter((h) => h !== null);
        p.ended = ends.length ? Math.max(...ends) : null;
        p.due = p.ended !== null && p.ended >= 48 && p.ended > lineAt;
        p.chatErased = p.due && rnd() < 0.8;
        return p;
      });
      const requests = Array.from({ length: Math.floor(rnd() * 2) }, () => pick(HOURS));
      if (n < from) continue;
      for (const p of pairs) await pair(p);
      for (const [i, h] of requests.entries()) await request(`r${i}`, "p0", h);
      if (waiting) await sql("UPDATE erase_line SET line = now() - interval '100 hours'");
      const late = requests.some((h) => h >= 60) || pairs.some((p) => (p.ended !== null && p.ended >= 60
        && (!p.chatErased || p.consent || p.calls.some((c) => !Object.keys(c.held).length)))
        || [p.a, p.b].some(([s, h]) => (s === "closed" || s === "asked") && h >= 696));
      const room = pairs.some((p) => p.due && p.calls.some((c) => Object.values(c.held).some((m) => m >= 60)));
      const model = [...(late ? [LATE] : []), ...(room ? [ROOM] : []), ...(waiting ? ["erase_waits_for_clock"] : [])].sort();
      const run = await loopOn(pool);
      const said = await run.minute();
      const key = said.join("+") || "-";
      seen[key] = (seen[key] ?? 0) + 1;
      if (JSON.stringify(said) !== JSON.stringify(model)) wrong.push({ n, said, model, errors: [...errors], pairs, requests });
      if (!waiting) {
        let last;
        for (let i = 0; i < 3; i++) last = await run.minute();
        const why = pairs.some((p) => p.due && p.calls.some((c) => Object.keys(c.held).length || ["accepted", "ringing"].includes(c.state)));
        if (last.length && !why) stuck.push({ n, last, errors: [...errors], pairs, requests });
      }
      await kit.clean();
    }
    console.log("said", JSON.stringify(seen), "wrong", wrong.length, "stuck", stuck.length);
    for (const w of [...wrong.slice(0, 4), ...stuck.slice(0, 4)]) console.log(JSON.stringify(w));
    expect([wrong.length, stuck.length]).toEqual([0, 0]);
  });
}
