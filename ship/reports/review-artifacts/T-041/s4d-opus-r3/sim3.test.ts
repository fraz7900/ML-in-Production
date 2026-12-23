// T-041 S4d, Opus review round 2: a random simulation of joins, leaves, webhooks, join checks, slow answers, errors,
// lock waits, new rooms, hang-ups and restarts around the REAL loop (rooms/occupancy.ts), in virtual time.
// The rule it checks (orchestrator): a call is never ended while two people are in it whom the server knows (an allowed join
// or a LiveKit answer), and a second person it cannot know of is missed for at most 3 s.
import { expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { createOccupancy, type Occupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { useBackend } from "./stubs.js";

const RUNS = Number(process.env.RUNS ?? 300);
const SEED = Number(process.env.SEED ?? 1);
const RUN_MS = 400_000;

interface Session { arrived: number; known: boolean }
interface Look { asked: number; answered: number; people: Set<string>; sid: string; epoch: number }
interface SimCall {
  id: string; sid: string; state: string; present: Map<string, Session>; looks: Look[];
  holder?: symbol; queue: Array<{ who: symbol; grant: () => void }>; fewSince: number;
  moved: number; fresh: number; met: Set<string>; first: Map<string, number>; lastTogether: number; lastPair: number;
}
interface Settings { calls: number; slow: number; errors: number; lost: number; webhookLate: number; holds: number; churn: number; talk: number; outages: number }
const totals = { ends: 0, strong: 0, unknownMissed: 0, longestMissed: 0, early: 0, joins: 0, looks: 0, connections: 0, asksUnderLock: 0,
  secondEnd: 0, marksWhileAsking: 0,
  tooSoon: 0, soonest: Infinity, returns: 0, returnsLongest: 0, returnsLongestQuiet: 0, longestClean: 0, longestCleanWhere: "", openClean: 0, unansweredLooks: 0 };
const problems: string[] = [];
const waits: number[] = [];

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

async function simulate(seed: number, settings: Settings, ordinary = false): Promise<void> {
  const random = generator(seed);
  const between = (low: number, high: number) => low + random() * (high - low);
  const chance = (p: number) => random() < p;
  let now = 0;
  let order = 0;
  let over = false;
  let events: Array<{ at: number; order: number; run: () => void }> = [];
  const after = (ms: number, run: () => void) => { events.push({ at: now + ms, order: order += 1, run }); };
  const sleep = (ms: number) => new Promise<void>((resolve) => { after(ms, resolve); });
  const calls = new Map<string, SimCall>();
  let epoch = 0;
  let epochAt = 0;
  let occupancy: Occupancy = createOccupancy();
  let connections = 0;
  let serial = 0;

  const acquire = (call: SimCall, limit: number): Promise<symbol> => new Promise((resolve, reject) => {
    const who = Symbol("holder");
    const grant = () => { call.holder = who; resolve(who); };
    if (!call.holder) { grant(); return; }
    const entry = { who, grant };
    call.queue.push(entry);
    after(limit, () => {
      const index = call.queue.indexOf(entry);
      if (index < 0) return;
      call.queue.splice(index, 1);
      reject(Object.assign(new Error("lock timeout"), { code: "55P03" }));
    });
  });
  const release = (call: SimCall, who: symbol) => {
    if (call.holder !== who) return;
    call.holder = undefined;
    call.queue.shift()?.grant();
  };
  const latency = () => (chance(settings.slow) ? between(100, 2_300) : between(1, 60));
  const statement = () => sleep(between(0.2, 3));

  const meets = (call: SimCall, identity: string) => {
    const key = `${epoch} ${call.sid} ${identity}`;
    if (!call.met.has(key)) { call.met.add(key); call.fresh = now; }
  };
  const isClean = settings.errors === 0 && settings.outages === 0 && settings.slow === 0 && settings.holds === 0;
  const clean = (call: SimCall, open: boolean) => {
    if (!isClean || call.present.size >= 2) return;
    const waited = now - Math.max(call.fewSince, call.moved, epochAt, call.fresh);
    if (waited > totals.longestClean) {
      totals.longestClean = waited;
      totals.longestCleanWhere = `seed ${seed} ${call.id}${open ? " still open" : ""} at ${now.toFixed(0)}`;
    }
    if (open && waited > 37_000) totals.openClean += 1;
  };
  // ---- What the loop's end is measured against.
  const judge = (call: SimCall) => {
    totals.ends += 1;
    clean(call, false);
    if (call.state !== "accepted") totals.secondEnd += 1;
    const here = [...call.present.values()];
    const last = call.looks.at(-1)!;
    if (here.length >= 2) {
      const together = now - Math.max(...here.map((session) => session.arrived));
      if (here.every((session) => session.known)) {
        totals.strong += 1;
        problems.push(`seed ${seed}: ${call.id} ended at ${now.toFixed(0)} with two known people, together ${together.toFixed(0)} ms`);
      } else {
        totals.unknownMissed += 1;
        totals.longestMissed = Math.max(totals.longestMissed, together);
      }
    }
    // The run of answers "fewer than two", without a gap of more than 10 s, in this room and this memory.
    let first = last;
    for (let index = call.looks.length - 1; index >= 0; index -= 1) {
      const look = call.looks[index]!;
      if (look.people.size >= 2 || look.epoch !== epoch || look.sid !== last.sid || first.answered - look.answered > 10_000) break;
      first = look;
    }
    if (last.asked - first.answered < 29_750 || last.people.size >= 2) {
      totals.early += 1;
      problems.push(`seed ${seed}: ${call.id} ended at ${now.toFixed(0)} after only ${(last.asked - first.answered).toFixed(0)} ms seen`);
    }
    for (const [identity, arrivedAt] of call.first) {
      totals.soonest = Math.min(totals.soonest, last.asked - arrivedAt);
      if (last.asked - arrivedAt < 29_750) {
        totals.tooSoon += 1;
        problems.push(`seed ${seed}: ${call.id} ended at ${now.toFixed(0)}, ${identity} first came at ${arrivedAt.toFixed(0)}`);
      }
    }
    // Not a problem by the design (843), but how long can a return be that saves nothing?
    if (here.length < 2 && now - call.lastTogether < 29_750) {
      totals.returns += 1;
      totals.returnsLongest = Math.max(totals.returnsLongest, call.lastPair);
      if (settings.errors === 0 && settings.outages === 0) totals.returnsLongestQuiet = Math.max(totals.returnsLongestQuiet, call.lastPair);
    }
    if (here.length < 2) waits.push(now - call.fewSince);
  };

  useBackend({
    async change(operation) {
      connections += 1;
      totals.connections = Math.max(totals.connections, connections);
      const held: Array<[SimCall, symbol]> = [];
      const db = { held, query: statement };
      try {
        return await operation(db, () => undefined);
      } finally {
        await statement();
        for (const [call, who] of held) release(call, who);
        connections -= 1;
        await sleep(latency()); // the clean-up after the commit
      }
    },
    async lockCall(db, id) {
      await statement();
      const call = calls.get(id)!;
      const who = await acquire(call, 2_000);
      (db as { held: Array<[SimCall, symbol]> }).held.push([call, who]);
      if (call.state !== "accepted") return undefined;
      await statement();
      return { call: { id }, now: new Date(0) };
    },
    async current(_db, id) {
      const { state, sid } = calls.get(id)!;
      await statement();
      return { state, room_sid: sid };
    },
    async finishCall(_db, { id }) {
      const call = calls.get(id)!;
      judge(call);
      call.state = "ended";
      await statement();
    },
  });

  // ---- LiveKit.
  let downUntil = 0;
  const outages = async (): Promise<void> => {
    while (!over) { await sleep(between(500, 20_000)); downUntil = now + between(2_000, 9_500); await sleep(downUntil - now); }
  };
  if (settings.outages > 0) void outages();
  const answer = async <T>(read: () => T): Promise<T> => {
    if (now < downUntil && chance(settings.outages)) { totals.unansweredLooks += 1; await sleep(between(1, 300)); throw new Error("LiveKit"); }
    if (connections > 0) totals.asksUnderLock += 1;
    if (chance(settings.errors)) { await sleep(chance(0.3) ? 2_000 : between(1, 500)); throw new Error("LiveKit"); }
    const takes = latency();
    const reads = random() * Math.min(takes, 2_000);
    await sleep(reads);
    const value = read();
    await sleep(Math.min(takes, 2_000) - reads);
    if (takes > 2_000) throw new Error("timeout");
    return value;
  };
  const services = {
    pool: { query: async () => {
      await statement();
      const rows = [...calls.values()].filter((call) => call.state === "accepted").map((call) => ({ id: call.id, room_sid: call.sid }));
      await statement();
      return { rows };
    } },
    media: {
      rooms: async (names: string[]) => answer(() => names.map((name) => ({ name, sid: calls.get(name)!.sid, metadata: "" }))),
      participants: async (id: string) => {
        const call = calls.get(id)!;
        const asked = now;
        totals.looks += 1;
        const sessions = await answer(() => [...call.present.entries()]);
        for (const [identity, session] of sessions) { session.known = true; meets(call, identity); if (!call.first.has(identity)) call.first.set(identity, now); }
        call.looks.push({ asked, answered: now, people: new Set(sessions.map(([identity]) => identity)), sid: call.sid, epoch });
        const list = sessions.map(([identity]) => ({ identity, sid: "PA" }));
        return chance(0.02) && list.length ? [...list, list[0]!] : list;
      },
    },
  } as unknown as Services;

  // ---- People and the join check.
  const joinCheck = async (call: SimCall, identity: string, session: Session, sid: string) => {
    await sleep(chance(settings.webhookLate) ? between(100, 4_000) : between(2, 60));
    await sleep(latency()); // the probe
    let who: symbol;
    try { who = await acquire(call, 5_000); } catch { return; }
    await statement();
    if (call.state === "accepted" && call.sid === sid) {
      occupancy.arrived(call.id, identity);
      meets(call, identity);
      if (!call.first.has(identity)) call.first.set(identity, now);
      const rollsBack = chance(0.02);
      if (!rollsBack) session.known = true;
      totals.joins += 1;
      await sleep(chance(settings.holds) ? between(100, 2_600) : between(0.2, 5));
    }
    release(call, who);
  };
  const crowd = (call: SimCall) => { if (call.present.size < 2 && call.fewSince === Infinity) call.fewSince = now; };
  const enters = (call: SimCall, identity: string) => {
    const session: Session = { arrived: now, known: false };
    call.present.set(identity, session);
    if (call.present.size >= 2) call.fewSince = Infinity;
    if (!chance(settings.lost)) void joinCheck(call, identity, session, call.sid);
    return session;
  };
  const leaves = (call: SimCall, identity: string, session: Session) => {
    if (call.present.get(identity) !== session) return;
    const pair = [...call.present.values()];
    if (pair.length >= 2 && pair.every((one) => one.known)) {
      call.lastTogether = now;
      call.lastPair = now - Math.max(...pair.map((one) => one.arrived));
    }
    call.present.delete(identity);
    crowd(call);
  };
  const newCall = () => {
    const call: SimCall = { id: `c${serial += 1}`, sid: `RM_${serial}`, state: "accepted", present: new Map(), looks: [], queue: [], fewSince: now, moved: now, fresh: 0, met: new Set(), first: new Map(), lastTogether: -Infinity, lastPair: 0 };
    calls.set(call.id, call);
    return call;
  };
  // Mostly one person at a time, with the two changing places; sometimes both. That keeps every call near its limit.
  const live = async (slot: number): Promise<void> => {
    await sleep(random() * 3_000);
    while (!over) {
      const call = newCall();
      let inside: Array<[string, Session]> = [];
      while (!over && call.state === "accepted") {
        const move = random();
        if (move < settings.talk) {
          for (const identity of ["A", "B"]) if (!call.present.has(identity)) inside.push([identity, enters(call, identity)]);
          await sleep(chance(0.5) ? between(50, 4_000) : between(4_000, 15_000));
          const [identity, session] = inside[Math.floor(random() * inside.length)]!;
          leaves(call, identity, session);
        } else if (move < settings.talk + settings.churn) {
          // One drops; the other comes, a moment before, after or at the same time; the first may be back at once.
          const other = call.present.has("A") ? "B" : "A";
          for (const [identity, session] of inside) after(between(0, 1_500), () => leaves(call, identity, session));
          await sleep(between(0, 1_500));
          inside.push([other, enters(call, other)]);
          if (chance(0.5)) {
            await sleep(between(0, 2_500));
            const back = other === "A" ? "B" : "A";
            if (!call.present.has(back) && call.state === "accepted") inside.push([back, enters(call, back)]);
          }
        }
        inside = inside.filter(([identity, session]) => call.present.get(identity) === session);
        await sleep(chance(0.4) ? between(10, 3_000) : between(3_000, 34_000));
        if (ordinary) continue;
        if (chance(0.01)) { // a new room: everybody is out
          const who = await acquire(call, 60_000).catch(() => undefined);
          if (who) { call.sid = `RM_${call.id}_${now}`; call.present.clear(); crowd(call); call.moved = now; await statement(); release(call, who); }
        }
        if (chance(0.01)) { // hang-up
          const who = await acquire(call, 60_000).catch(() => undefined);
          if (who) { call.state = "ended"; await statement(); release(call, who); }
        }
      }
      if (slot < 0) return;
      await sleep(random() * 2_000);
    }
  };
  // Tokens, reads and clean-ups that hold a call row for a while.
  const holdRows = async (): Promise<void> => {
    while (!over) {
      await sleep(between(50, 1_500));
      const open = [...calls.values()].filter((call) => call.state === "accepted");
      const call = open[Math.floor(random() * open.length)];
      if (!call) continue;
      const who = await acquire(call, 5_000).catch(() => undefined);
      if (!who) continue;
      await sleep(chance(settings.holds) ? between(100, 2_600) : between(0.2, 10));
      release(call, who);
    }
  };

  for (let slot = 0; slot < settings.calls; slot += 1) void live(slot);
  if (settings.holds > 0) void holdRows();
  let running = false;
  let closing = new AbortController();
  const tick = () => {
    if (over) return;
    after(3_000 + random() * 8, tick);
    if (running) return;
    running = true;
    void occupancy.pass(services, () => now, closing.signal).catch(() => undefined).finally(() => { running = false; });
  };
  tick();
  if (!ordinary && chance(0.3)) after(between(60_000, 300_000), () => { // a restart: the memory is gone
    closing.abort();
    const wait = () => {
      if (running) { after(10, wait); return; }
      closing = new AbortController();
      occupancy = createOccupancy();
      epoch += 1;
      epochAt = now;
    };
    wait();
  });

  while (now < RUN_MS) {
    let next = 0;
    for (let index = 1; index < events.length; index += 1) {
      const [a, b] = [events[index]!, events[next]!];
      if (a.at < b.at || (a.at === b.at && a.order < b.order)) next = index;
    }
    const event = events[next];
    if (!event) break;
    events[next] = events.at(-1)!;
    events.pop();
    now = event.at;
    event.run();
    await new Promise<void>((resolve) => { setImmediate(resolve); });
  }
  over = true;
  for (const call of calls.values()) if (call.state === "accepted") clean(call, true);
  events = [];
}

it("random schedules: no end with two known people, never early", async () => {
  for (let run = 0; run < RUNS; run += 1) {
    const random = generator(SEED * 100_000 + run);
    await simulate(SEED * 1_000_000 + run, {
      calls: 1 + Math.floor(random() * 14), slow: [0, 0.1, 0.4, 0.8][Math.floor(random() * 4)]!, errors: [0, 0.02, 0.15][Math.floor(random() * 3)]!,
      lost: [0, 0.1][Math.floor(random() * 2)]!, webhookLate: [0.05, 0.4][Math.floor(random() * 2)]!,
      holds: [0, 0.05, 0.4][Math.floor(random() * 3)]!, churn: 0.7, talk: 0.05,
      outages: [0, 0.7, 1][Math.floor(random() * 3)]!,
    });
  }
  console.log(JSON.stringify({ RUNS, SEED, ...totals }), problems.slice(0, 5).join("\n"));
  expect(totals.ends).toBeGreaterThan(RUNS / 4);
  expect({ strong: totals.strong, early: totals.early, secondEnd: totals.secondEnd, tooSoon: totals.tooSoon })
    .toEqual({ strong: 0, early: 0, secondEnd: 0, tooSoon: 0 });
  expect(totals.asksUnderLock).toBe(0);
  expect(totals.connections).toBeLessThanOrEqual(1);
  expect(totals.longestMissed).toBeLessThanOrEqual(3_100);
}, 280_000);

it("ordinary operation: how long a lone person waits", async () => {
  waits.length = 0;
  for (let run = 0; run < 60; run += 1) {
    await simulate(SEED * 7_000_000 + run, { calls: 10, slow: 0, errors: 0, lost: 0, webhookLate: 0, holds: 0, churn: 0, talk: 0, outages: 0 }, true);
  }
  waits.sort((a, b) => a - b);
  const share = (p: number) => ((waits[Math.floor(p * (waits.length - 1))] ?? NaN) / 1000).toFixed(2);
  console.log(`ordinary waits (${waits.length}): min ${share(0)} median ${share(0.5)} 99% ${share(0.99)} max ${share(1)} s`);
  expect(waits.length).toBeGreaterThan(100);
  expect(waits[0]).toBeGreaterThanOrEqual(29_750);
  expect(waits.at(-1)).toBeLessThanOrEqual(36_500);
}, 280_000);
