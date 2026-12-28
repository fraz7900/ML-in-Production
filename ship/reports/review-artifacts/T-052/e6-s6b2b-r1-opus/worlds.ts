// Question 6: the 300 worlds of the S6b1b review once more (same seed, same draws), with EVERY error that the loop swallows:
// also those of its questions and lists, which that review's tap did not see. After a world that says erase_failed, two
// more minutes show whether it is met again. `slow` puts this many ms before each statement of a step.
// @ts-nocheck
import { makeKit, TABLES } from "./kit.ts";

export function replay(start, count, from, { slowShare = 0, slow = 0 } = {}) {
  const kit = makeKit();
  const { sql, world, pair, request } = kit;
  it(`worlds ${from} to ${count} of seed ${start}, slow ${slow}`, async () => {
    let seed = start;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const HOURS = [10, 47, 49, 59, 61, 100, 300, 600, 670, 674, 695, 697, 800];
    const errors = [], failedWorlds = [], times = [];
    let statements = 0;
    const note = async (text, run) => {
      const at = performance.now();
      if (slowShare && ++statements % slowShare === 0) await new Promise((r) => setTimeout(r, slow));
      try { return await run(); } catch (error) {
        errors.push([error.code ?? error.message, Math.round(performance.now() - at), text.replace(/\s+/g, " ").slice(0, 110)]);
        throw error;
      } finally { times.push(performance.now() - at); }
    };
    const tapped = world.tapped(note);
    const pool = Object.create(tapped, { query: { value: (text, values) => note(text, () => world.pool.query(text, values)) } });
    let worlds = 0;
    for (let n = 0; n < count; n++) {
      const waiting = rnd() < 0.25;
      const pairs = Array.from({ length: 1 + Math.floor(rnd() * 2) }, (_, i) => {
        const side = () => { const state = pick(["open", "open", "open", "barred", "closed", "asked"]); return [state, pick(HOURS)]; };
        const p = { tag: `p${i}`, a: side(), b: side(), removed: rnd() < 0.5 ? pick(HOURS) : null, consent: rnd() < 0.4, calls: [] };
        const live = rnd() < 0.2;
        for (let c = 0; c < Math.floor(rnd() * 3); c++) {
          const held = {};
          for (const t of TABLES) if (rnd() < 0.25) held[t] = pick([5, 50, 70, 5000]);
          p.calls.push({ state: live && c === 0 ? pick(["accepted", "ringing"]) : pick(["ended", "declined", "expired", "cancelled"]), held });
        }
        const ends = [p.removed, ...[p.a, p.b].filter(([s]) => s === "closed" || s === "asked").map(([, h]) => h)].filter((h) => h !== null);
        const ended = ends.length ? Math.max(...ends) : null;
        p.chatErased = ended !== null && ended >= 48 && ended > (waiting ? 100 : 48) && rnd() < 0.8;
        return p;
      });
      const requests = Array.from({ length: Math.floor(rnd() * 2) }, () => pick(HOURS));
      if (n < from) continue;
      worlds++;
      for (const p of pairs) await pair(p);
      for (const [i, h] of requests.entries()) await request(`r${i}`, "p0", h);
      if (waiting) await sql("UPDATE erase_line SET line = now() - interval '100 hours'");
      errors.length = 0;
      const run = await kit.loopOn(pool);
      const said = await run.minute();
      if (said.includes("erase_failed") || errors.length) {
        const first = [...errors], later = [];
        const was = slowShare; slowShare = 0; // the machine is quiet again
        for (let i = 0; i < 2; i++) { errors.length = 0; later.push([await run.minute(), [...errors]]); }
        slowShare = was;
        failedWorlds.push({ n, said, first, later });
      }
      await kit.clean();
    }
    times.sort((a, b) => a - b);
    console.log(`WORLDS ${from}-${count} slow ${slow}: ${worlds} worlds, ${failedWorlds.length} with a swallowed error; statement ms: median ${times[times.length >> 1].toFixed(1)}, 99% ${times[Math.floor(times.length * 0.99)].toFixed(1)}, max ${times.at(-1).toFixed(0)}`);
    for (const f of failedWorlds.slice(0, 6)) console.log(JSON.stringify(f));
    console.log("worlds that say erase_failed again in a quiet minute:", failedWorlds.filter((f) => f.later.some(([said]) => said.includes("erase_failed"))).length);
    expect(failedWorlds.filter((f) => f.later.some(([said]) => said.includes("erase_failed")))).toEqual([]);
  });
}
