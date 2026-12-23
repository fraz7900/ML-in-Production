// REVIEW S5c3d: the real loop against an oracle written from the README rule, on random schedules in virtual time.
// Rule: a wait starts with the first short answer (fewer than two people) that does not miss somebody let into this room
// while it was asked; it goes on while answers in the same room are short and at most 10 s apart; a first arrival in the
// CALL ends it, a return does not. The call is due when the last question is 29.75 s or more after that first answer.
import { expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { createOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";

const RUNS = Number(process.env.RUNS ?? 20_000);
const SEED = Number(process.env.SEED ?? 1);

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

async function run(seed: number) {
  const random = generator(seed);
  const chance = (p: number) => random() < p;
  const people = ["a", "b"];
  const occupancy = createOccupancy();
  let now = 0;
  let sid: string | null = chance(0.7) ? "r1" : null;
  let rooms = 1;
  const inside = new Set<string>();
  let silentUntil = 0;
  let due = false;
  const log: string[] = [];
  const note = (text: string) => { log.push(`${(now / 1000).toFixed(1)} ${text}`); };

  // The oracle's own memory, fed by the schedule and not by the loop.
  const ever = new Set<string>();
  let room: { sid: string | null; seen: Set<string>; since?: number; last?: number } | undefined;
  let asking = false;
  let missedCandidates = new Set<string>();
  const letIn = (who: string) => {
    note(`${who} let in${asking ? " during the question" : ""}`);
    occupancy.arrived("c", who);
    if (room && !room.seen.has(who)) {
      room.seen.add(who);
      if (asking) missedCandidates.add(who);
      if (!ever.has(who)) delete room.since;
    }
    ever.add(who);
  };
  const act = () => {
    const who = people[Math.floor(random() * 2)]!;
    if (inside.has(who)) { inside.delete(who); note(`${who} out`); } else if (sid) { inside.add(who); letIn(who); }
  };
  const services = {
    pool: {
      query: async () => ({ rows: [{ id: "c", room_sid: sid }] }),
      connect: async () => { due = true; throw new Error("due"); },
    },
    media: {
      rooms: async () => { if (now < silentUntil) throw new Error("LiveKit"); return sid ? [{ name: "c" }] : []; },
      participants: async () => {
        // The question: the watch of this room is there, and only joins from now on may be missing in the answer.
        if (!room || room.sid !== sid) room = { sid, seen: new Set(room ? [] : ever) };
        const watch = room;
        asking = true;
        missedCandidates = new Set();
        const asked = now;
        if (chance(0.25)) { now += 100; act(); }
        const answer = [...inside];
        if (chance(0.35)) { now += 100; act(); }
        if (chance(0.1)) { now += 100; act(); }
        now += Math.floor(random() * 1_500);
        asking = false;
        if (chance(0.08)) { note("error"); throw new Error("LiveKit"); }
        const newcomer = answer.some((who) => !ever.has(who));
        const goesOn = watch.since !== undefined && !newcomer && now - watch.last! <= 10_000;
        const misses = [...missedCandidates].some((who) => !answer.includes(who));
        for (const who of answer) { ever.add(who); watch.seen.add(who); }
        if (answer.length >= 2 || (!goesOn && misses)) delete watch.since;
        else { if (!goesOn) watch.since = now; watch.last = now; }
        expected = watch.since !== undefined && asked - watch.since >= 29_750;
        note(`answer [${answer}] since ${watch.since}`);
        return answer.map((identity) => ({ identity }));
      },
    },
  } as unknown as Services;
  let expected = false;
  for (let look = 0; look < 60; look += 1) {
    now = Math.max(now, look * 3_000);
    if (chance(0.2)) act();
    if (chance(0.06)) { sid = chance(0.3) ? null : `r${rooms += 1}`; inside.clear(); note(`room ${sid}`); }
    if (now >= silentUntil && chance(0.07)) { silentUntil = now + 3_000 + random() * 17_000; note("silence"); }
    due = false;
    expected = false;
    await occupancy.pass(services, () => now).catch(() => undefined);
    if (due !== expected) return { wrong: due ? "too early" : "missed", log };
    if (due) return { ended: true, log };
  }
  return { log };
}

it(`the loop agrees with the oracle at every look, seed ${SEED}`, async () => {
  let ended = 0;
  const wrong: string[] = [];
  let count = 0;
  for (let index = 0; index < RUNS; index += 1) {
    const outcome = await run(SEED * 1_000_003 + index);
    if (outcome.ended) ended += 1;
    if (outcome.wrong) { count += 1; if (wrong.length < 1) wrong.push(`${outcome.wrong}: ${outcome.log.join(" | ")}`); }
  }
  console.log(`MODEL seed ${SEED}: ${RUNS} schedules, ${ended} ended, ${count} differ. ${wrong[0] ?? ""}`);
  expect(count).toBe(0);
}, 100_000);
