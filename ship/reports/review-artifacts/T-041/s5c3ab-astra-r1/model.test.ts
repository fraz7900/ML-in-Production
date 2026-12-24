// T-041 S4d, Opus review round 4: one call, the REAL loop, virtual time, and a model of my own.
// The model: the 30 s begin at the latest of (a) the accept, (b) each person's FIRST allowed join or first listing, in
// whatever room, (c) the last moment two people were in (for "too early": the last answer that showed two, since a short
// reunion between two answers is not noticed by design, 843). A return moves nothing. `room` says what the room does:
//  ready:     it is there from the accept on
//  late:      room_sid is null for up to 2 s after the accept (CreateRoom is on its way), then set
//  replaced:  as ready, and replaced once at a random time; everybody is out then
// SIM=1 is needed (see vitest.config.mjs).
import { expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { createOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { useBackend } from "./stubs.js";

const RUNS = Number(process.env.RUNS ?? 4000);
const SEED = Number(process.env.SEED ?? 1);
const HORIZON_MS = 200_000;
type Room = "ready" | "late" | "replaced";
interface Trouble { errors: number; slow: number }

function generator(seed: number) {
  let state = seed >>> 0;
  return () => { // mulberry32
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Outcome { seen: number; late: number; together: boolean; ended: boolean; log: string[] }

async function run(seed: number, room: Room, trouble: Trouble): Promise<Outcome> {
  const random = generator(seed);
  const between = (low: number, high: number) => low + random() * (high - low);
  let now = 0;
  let serial = 0;
  let events: Array<{ at: number; order: number; run: () => void }> = [];
  const plan = (at: number, action: () => void) => { events.push({ at, order: serial += 1, run: action }); };
  // The loop is the only thing that waits, so waiting means: let the world go on until then.
  const wait = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      const next = events.filter((event) => event.at <= until).sort((a, b) => a.at - b.at || a.order - b.order)[0];
      if (!next) break;
      events = events.filter((event) => event !== next);
      now = next.at;
      next.run();
    }
    now = until;
  };

  const log: string[] = [];
  const note = (text: string) => { log.push(`${(now / 1000).toFixed(2)} ${text}`); };
  const occupancy = createOccupancy();
  let sid: string | null = room === "late" ? null : "r1";
  let ended = false;
  const present = new Set<string>();
  const first = new Map<string, number>();
  let pairEnded = 0;
  const known = (who: string) => { if (!first.has(who)) { first.set(who, now); note(`first of ${who}`); } };
  const leave = (who: string) => {
    if (!present.has(who)) return;
    if (present.size === 2) pairEnded = now;
    present.delete(who);
    allowedNow.delete(who);
    note(`${who} leaves`);
  };
  const enter = (who: string) => {
    if (sid === null || present.has(who)) return;
    const into = sid;
    present.add(who);
    note(`${who} enters`);
    plan(now + between(2, 80), () => { // the webhook and the join check
      if (ended || sid !== into) return;
      occupancy.arrived("c", who);
      known(who);
      if (present.has(who)) allowedNow.add(who);
    });
  };
  // A pair that fell between two answers is not a reason (843, settled): `pairSeen` is the last answer with two people.
  let pairSeen = 0;
  const allowedNow = new Set<string>(); // who is in now and was allowed or listed
  const began = () => Math.max(0, pairSeen, ...first.values());
  const beganInTruth = () => Math.max(0, pairEnded, ...first.values());

  if (room === "late") plan(between(20, 2_000), () => { sid = "r1"; note("room r1"); });
  if (room === "replaced") plan(random() < 0.4 ? between(0, 4_000) : between(0, 60_000), () => {
    for (const who of [...present]) leave(who);
    sid = "r2";
    note("room r2");
  });
  // People: short visits, mostly early, then returns at any time; sometimes somebody stays.
  const people = random() < 0.5 ? ["A"] : ["A", "B"];
  for (const who of people) {
    let at = random() < 0.7 ? between(0, 3_500) : between(0, 40_000);
    const visits = 1 + Math.floor(random() * 4);
    for (let visit = 0; visit < visits; visit += 1) {
      const stays = random() < 0.15 ? between(3_000, 40_000) : between(20, 2_500);
      const from = at;
      plan(from, () => enter(who));
      plan(from + stays, () => leave(who));
      at = from + stays + (random() < 0.3 ? between(5, 3_000) : between(3_000, 30_000));
    }
  }

  let lastAsked = 0;
  const latency = () => (random() < trouble.slow ? between(200, 1_900) : between(1, 25));
  const ask = async <T>(read: () => T): Promise<T> => {
    const takes = latency();
    const reads = random() * takes;
    await wait(reads);
    const value = read();
    await wait(takes - reads);
    if (random() < trouble.errors) throw new Error("LiveKit");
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
      rooms: async () => ask(() => (sid ? [{ name: "c", sid, metadata: "" }] : [])),
      participants: async () => {
        lastAsked = now;
        const list = await ask(() => [...present]);
        for (const who of list) { known(who); if (present.has(who)) allowedNow.add(who); }
        if (list.length === 2) pairSeen = now;
        return list.map((identity) => ({ identity, sid: "PA" }));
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
      result = { seen: lastAsked - began(), late: now - beganInTruth(), together: allowedNow.size === 2, ended: true, log };
    },
  });

  let tick = between(0, 3_000); // where the accept falls between two passes
  while (!ended && now < HORIZON_MS) {
    if (tick > now) await wait(tick - now);
    await occupancy.pass(services, () => now).catch(() => undefined);
    tick += 3_000 * Math.max(1, Math.ceil((now - tick) / 3_000));
  }
  return result ?? { seen: Infinity, late: Infinity, together: false, ended: false, log };
}

async function sample(room: Room, trouble: Trouble) {
  const outcomes: Outcome[] = [];
  for (let index = 0; index < RUNS; index += 1) outcomes.push(await run(SEED * 1_000_003 + index, room, trouble));
  const ends = outcomes.filter((outcome) => outcome.ended);
  const lates = ends.map((outcome) => outcome.late).sort((a, b) => a - b);
  const worst = ends.reduce((a, b) => (b.late > a.late ? b : a));
  const summary = { room, ...trouble, runs: RUNS, ends: ends.length, together: ends.filter((outcome) => outcome.together).length,
    shortest: Math.min(...ends.map((outcome) => outcome.seen)), median: lates[Math.floor(lates.length / 2)], longest: lates.at(-1),
    over33_3: lates.filter((ms) => ms > 33_300).length, over36_5: lates.filter((ms) => ms > 36_500).length };
  console.log(JSON.stringify(summary), "\nlongest:", worst.log.join(" | "));
  return summary;
}
const quiet = { errors: 0, slow: 0 };

it("ready: never early, never later than about 33 s", async () => {
  const { ends, together, shortest, longest, over33_3 } = await sample("ready", quiet);
  expect({ ends, together }).toEqual({ ends: RUNS, together: 0 });
  expect(shortest).toBeGreaterThanOrEqual(29_750);
  // A join allowed during the deciding look costs one look more (documented): rare, and never two.
  expect(over33_3).toBeLessThanOrEqual(RUNS / 200);
  expect(longest).toBeLessThanOrEqual(36_500);
}, 120_000);

it("ready, with errors and slow answers: never early", async () => {
  const { together, shortest } = await sample("ready", { errors: 0.15, slow: 0.3 });
  expect(together).toBe(0);
  expect(shortest).toBeGreaterThanOrEqual(29_750);
}, 120_000);

it("late: the room comes after the accept; never early, never later than about 33 s after the last reason (or the room)", async () => {
  const { together, shortest, longest } = await sample("late", quiet);
  expect(together).toBe(0);
  expect(shortest).toBeGreaterThanOrEqual(29_750);
  expect(longest).toBeLessThanOrEqual(36_500);
}, 120_000);

it("replaced: OBSERVED, how early and how late", async () => {
  await sample("replaced", quiet);
}, 120_000);
