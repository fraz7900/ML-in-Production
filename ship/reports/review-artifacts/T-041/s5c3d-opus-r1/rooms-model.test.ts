// T-041 S5c3b, Opus review: a model of my own. One call, the REAL loop, virtual time (SIM=1). Beyond the S4d model:
//  - 0 to 3 room changes, each r -> (null for up to 3 s, sometimes) -> new room, sometimes with both rooms listed for a while;
//  - whoever was in comes back into the new room by themselves (as the app does), usually;
//  - optional outages of 4 to 20 s, single errors and slow answers.
// Judged:
//  together: two people who were let in or listed are in at the end (must be 0);
//  seen:     last question minus the latest of first arrivals / last answer with two / (must be >= 29.75 s);
//  parted:   end minus the last moment two let-in people were really in (reported: short reunions are settled, 843);
//  late:     end minus the latest of accept, first arrivals, last real pair, LAST ROOM CHANGE (quiet: must be <= 36.5 s).
import { expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { createOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { useBackend } from "./stubs.js";

const RUNS = Number(process.env.RUNS ?? 5000);
const SEED = Number(process.env.SEED ?? 7);
const HORIZON_MS = 400_000;
interface Trouble { errors: number; slow: number; outages: boolean }

function generator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Outcome { seen: number; late: number; parted: number; together: boolean; ended: boolean; log: string[] }

async function run(seed: number, trouble: Trouble): Promise<Outcome> {
  const random = generator(seed);
  const between = (low: number, high: number) => low + random() * (high - low);
  let now = 0;
  let serial = 0;
  let events: Array<{ at: number; order: number; run: () => void }> = [];
  const plan = (at: number, action: () => void) => { events.push({ at, order: serial += 1, run: action }); };
  const wait = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      const next = events.filter((event) => event.at <= until).sort((a, b) => a.at - b.at || a.order - b.order)[0];
      if (!next) break;
      events = events.filter((event) => event !== next);
      now = Math.max(now, next.at);
      next.run();
    }
    now = until;
  };
  const log: string[] = [];
  const note = (text: string) => { log.push(`${(now / 1000).toFixed(2)} ${text}`); };

  const occupancy = createOccupancy();
  let sid: string | null = null;
  let ended = false;
  let bothListedUntil = 0;
  let roomChanged = 0;
  let pairSeen = 0;
  let pairParted = -Infinity;
  let outageUntil = 0;
  const present = new Set<string>();
  const letIn = new Set<string>();
  const first = new Map<string, number>();
  const known = (who: string) => {
    if (!first.has(who)) { first.set(who, now); note(`first of ${who}`); }
    if (present.has(who)) letIn.add(who);
  };
  const leave = (who: string) => {
    if (!present.has(who)) return;
    if (letIn.size === 2) pairParted = now;
    present.delete(who);
    letIn.delete(who);
    note(`${who} out`);
  };
  const enter = (who: string) => {
    if (sid === null || present.has(who)) return;
    const into = sid;
    present.add(who);
    note(`${who} in ${into}`);
    plan(now + between(2, 80), () => {
      if (ended || sid !== into) return;
      occupancy.arrived("c", who);
      known(who);
    });
  };
  const setRoom = (next: string | null) => {
    const back = [...present];
    back.forEach(leave);
    sid = next;
    roomChanged = now;
    note(`room ${next}`);
    return back;
  };
  let rooms = 0;
  if (random() < 0.5) plan(between(10, 3_000), () => { if (sid === null) { setRoom(`r${rooms += 1}`); } });
  else { sid = `r${rooms += 1}`; }
  let changeAt = 3_000;
  const changes = Math.floor(random() * 4);
  for (let index = 0; index < changes; index += 1) {
    changeAt += random() < 0.4 ? between(0, 5_000) : between(0, 40_000);
    const gap = random() < 0.5 ? between(20, 3_000) : 0;
    const both = random() < 0.3 ? between(100, 7_000) : 0;
    plan(changeAt, () => {
      const back = setRoom(gap > 0 ? null : `r${rooms += 1}`);
      const ready = () => {
        if (sid === null) setRoom(`r${rooms += 1}`);
        bothListedUntil = now + both;
        for (const who of back) if (random() < 0.7) plan(now + between(100, 6_000), () => enter(who));
      };
      if (gap > 0) plan(now + gap, ready); else ready();
    });
    changeAt += gap;
  }
  for (const who of random() < 0.35 ? ["A"] : ["A", "B"]) {
    let at = random() < 0.7 ? between(0, 3_500) : between(0, 40_000);
    const visits = 1 + Math.floor(random() * 5);
    for (let visit = 0; visit < visits; visit += 1) {
      const stays = random() < 0.35 ? between(3_000, 50_000) : between(20, 2_500);
      const from = at;
      plan(from, () => enter(who));
      plan(from + stays, () => leave(who));
      at = from + stays + (random() < 0.3 ? between(5, 3_000) : between(3_000, 30_000));
    }
  }
  if (trouble.outages) {
    let at = between(0, 30_000);
    for (let index = 0; index < 3; index += 1) {
      const lasts = between(4_000, 20_000);
      plan(at, () => { outageUntil = now + lasts; note(`LiveKit away for ${(lasts / 1000).toFixed(1)}`); });
      at += lasts + between(1_000, 30_000);
    }
  }

  let lastAsked = 0;
  const ask = async <T>(read: () => T): Promise<T> => {
    const takes = random() < trouble.slow ? between(200, 1_900) : between(1, 25);
    const reads = random() * takes;
    await wait(reads);
    const value = read();
    const away = now < outageUntil;
    await wait(takes - reads);
    if (away || random() < trouble.errors) throw new Error("LiveKit");
    return value;
  };
  let result: Outcome | undefined;
  const services = {
    pool: { query: async () => {
      await wait(between(0.2, 40));
      const rows = ended ? [] : [{ id: "c", room_sid: sid }];
      await wait(between(0.2, 40));
      return { rows };
    } },
    media: {
      rooms: async () => ask(() => (sid ? [{ name: "c" }, ...(now < bothListedUntil ? [{ name: "c" }] : [])] : [])),
      participants: async () => {
        lastAsked = now;
        const list = await ask(() => [...present]);
        // Two rooms of one name is not an answer for the loop; the model counts people as known only by joins then.
        if (now >= bothListedUntil) { list.forEach(known); if (list.length === 2) pairSeen = now; }
        return list.map((identity) => ({ identity }));
      },
    },
  } as unknown as Services;
  useBackend({
    change: async (operation) => operation({ query: async () => wait(1) }, () => undefined),
    lockCall: async () => { await wait(between(0.5, 5)); return { call: { id: "c" }, now: new Date(0) }; },
    current: async () => ({ state: ended ? "ended" : "accepted", room_sid: sid }),
    finishCall: async () => {
      note("ENDED");
      ended = true;
      const firsts = [...first.values()];
      result = { seen: lastAsked - Math.max(0, pairSeen, ...firsts), parted: now - pairParted, together: letIn.size === 2,
        // While both rooms are listed there is no answer, so no count can start: that time is a reason too.
        late: now - Math.max(0, pairParted, roomChanged, bothListedUntil, ...firsts), ended: true, log };
    },
  });
  let tick = between(0, 3_000);
  while (!ended && now < HORIZON_MS) {
    if (tick > now) await wait(tick - now);
    await occupancy.pass(services, () => now).catch(() => undefined);
    tick += 3_000 * Math.max(1, Math.ceil((now - tick) / 3_000));
  }
  // Somebody who came back by themselves after their last planned leave stays for good. Two of them: rightly no end.
  if (!result) expect([seed, letIn.size]).toEqual([seed, 2]);
  return result ?? { seen: Infinity, late: Infinity, parted: Infinity, together: false, ended: false, log };
}

async function sample(label: string, trouble: Trouble) {
  const ends: Outcome[] = [];
  for (let index = 0; index < RUNS; index += 1) {
    const outcome = await run(SEED * 1_000_003 + index, trouble);
    if (outcome.ended) ends.push(outcome);
  }
  const by = (key: "seen" | "late" | "parted") => ends.map((outcome) => outcome[key]).sort((a, b) => a - b);
  const [seen, late, parted] = [by("seen"), by("late"), by("parted")];
  const worst = ends.reduce((a, b) => (b.late > a.late ? b : a));
  const hasty = ends.reduce((a, b) => (b.parted < a.parted ? b : a));
  const summary = { label, runs: RUNS, ends: ends.length, together: ends.filter((outcome) => outcome.together).length,
    shortestSeen: seen[0], shortestParted: parted[0], partedUnder20: parted.filter((ms) => ms < 20_000).length,
    partedUnder27: parted.filter((ms) => ms < 27_000).length, partedUnder29_7: parted.filter((ms) => ms < 29_700).length,
    medianLate: late[Math.floor(late.length / 2)], longestLate: late.at(-1), over36_5: late.filter((ms) => ms > 36_500).length };
  console.log(JSON.stringify(summary), "\nlongest:", worst.log.join(" | "), "\nsoonest after a pair:", hasty.log.join(" | "));
  return summary;
}

it("quiet: never with two in, never under 29.75 s, about 36.5 s at most after the last reason or room", async () => {
  const s = await sample("quiet", { errors: 0, slow: 0, outages: false });
  expect.soft([s.together, s.over36_5]).toEqual([0, 0]);
  expect.soft(s.shortestSeen).toBeGreaterThanOrEqual(29_750);
}, 110_000);

it("errors, slow answers: never with two in, never under 29.75 s", async () => {
  const s = await sample("trouble", { errors: 0.15, slow: 0.3, outages: false });
  expect.soft(s.together).toBe(0);
  expect.soft(s.shortestSeen).toBeGreaterThanOrEqual(29_750);
}, 110_000);

it("outages: never with two in, never under 29.75 s", async () => {
  const s = await sample("outages", { errors: 0.05, slow: 0.2, outages: true });
  expect.soft(s.together).toBe(0);
  expect.soft(s.shortestSeen).toBeGreaterThanOrEqual(29_750);
}, 110_000);
