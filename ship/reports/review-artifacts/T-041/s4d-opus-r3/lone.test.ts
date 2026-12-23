// T-041 S4d, Opus review round 3: can the first-arrival rule keep a lone call alive for longer than the design accepts?
// The real loop with stand-ins (./stubs.ts), the time in the test's hand. Also: how long a return can be that saves nothing.
import { describe, expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { createOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { useBackend } from "./stubs.js";

function one() {
  let now = 0;
  let sid = "r1";
  let present: string[] = [];
  let endedAt: number | undefined;
  let fails = false;
  let during: (() => void) | undefined; // after LiveKit read the room, before the answer is noted
  let locking: (() => void) | undefined; // while the end waits for the row
  const occupancy = createOccupancy();
  useBackend({
    change: async (operation) => operation({ query: async () => undefined }, () => undefined),
    lockCall: async (_db, id) => { locking?.(); return { call: { id }, now: new Date(0) }; },
    current: async () => ({ state: "accepted", room_sid: sid }),
    finishCall: async () => { endedAt = now / 1000; },
  });
  const services = {
    pool: { query: async () => ({ rows: endedAt === undefined ? [{ id: "c", room_sid: sid }] : [] }) },
    media: {
      rooms: async () => [{ name: "c", sid, metadata: "" }],
      participants: async () => {
        if (fails) throw new Error("LiveKit");
        const list = present.map((identity) => ({ identity, sid: identity }));
        during?.();
        return list;
      },
    },
  } as unknown as Services;
  return {
    set: (state: { present?: string[]; sid?: string; fails?: boolean; during?: (() => void) | undefined; locking?: (() => void) | undefined }) => {
      if (state.present) present = state.present;
      if (state.sid) sid = state.sid;
      if (state.fails !== undefined) fails = state.fails;
      if ("during" in state) during = state.during;
      if ("locking" in state) locking = state.locking;
    },
    allowed: (identity: string) => occupancy.arrived("c", identity),
    // Passes every 3 s from `from` to `to`; `each` runs before a pass.
    run: async (from: number, to: number, each: (second: number) => void = () => undefined) => {
      for (let second = from; second <= to && endedAt === undefined; second += 3) {
        now = second * 1000;
        each(second);
        await occupancy.pass(services, () => now).catch(() => undefined);
      }
      return endedAt;
    },
  };
}

describe("how long a lone call can live", () => {
  it("nobody, then A allowed but never listed, then B allowed but never listed: under two minutes", async () => {
    const c = one();
    const ended = await c.run(0, 600, (second) => { if (second === 27) c.allowed("A"); if (second === 54) c.allowed("B"); });
    console.log(`two phantoms, each as late as possible: ended at ${ended} s`);
    expect(ended).toBeLessThanOrEqual(90);
  });

  it("the same phantom allowed again before every look changes nothing", async () => {
    const c = one();
    const ended = await c.run(0, 600, () => { c.allowed("A"); });
    console.log(`A allowed before every look, never listed: ended at ${ended} s`);
    expect(ended).toBeLessThanOrEqual(36);
  });

  it("A listed, and A allowed again before every look", async () => {
    const c = one();
    c.set({ present: ["A"] });
    const ended = await c.run(0, 600, () => { c.allowed("A"); });
    console.log(`A listed and allowed before every look: ended at ${ended} s`);
    expect(ended).toBeLessThanOrEqual(36);
  });

  it.each([1, 2, 3, 5])("joins of a returning person that fall between question and end in %i looks each cost one look, no more", async (looks) => {
    const c = one();
    c.set({ present: ["A"] });
    let left = looks;
    let second = 0;
    c.set({ during: () => { if (second >= 30 && left > 0) { left -= 1; c.allowed("B"); } } });
    // B was seen before, so only the mark works.
    c.set({ present: ["A", "B"] });
    await c.run(0, 0);
    c.set({ present: ["A"] });
    const ended = await c.run(3, 600, (at) => { second = at - 3; });
    console.log(`returns in ${looks} deciding looks: ended at ${ended} s`);
    expect(ended).toBe(33 + 3 * looks);
  });

  it("OBSERVED, not judged here: a return in EVERY deciding window keeps the call open for good (843's other side)", async () => {
    const c = one();
    c.set({ present: ["A", "B"] });
    await c.run(0, 0);
    c.set({ present: ["A"], during: () => { c.allowed("B"); } });
    const ended = await c.run(3, 3_600);
    console.log(`a return inside every question: ended at ${ended ?? "never (1 h)"}`);
    expect(ended).toBeUndefined();
  });

  it("a newcomer in the very first question of every new room costs one wait for each room", async () => {
    const c = one();
    let room = 1;
    const ended = await c.run(0, 600, (second) => { if (second % 27 === 0 && second < 100) { c.set({ sid: `r${room += 1}` }); c.allowed("A"); } });
    console.log(`four rooms, 27 s apart: ended at ${ended} s`);
    expect(ended).toBeLessThanOrEqual(81 + 33);
  });
});

describe("first arrivals", () => {
  // B's first allowed join at every half second, B gone again after `stays`, any subset of the four looks after it failing.
  it.each(["before the first question", "between looks", "during the question", "while the end waits for the row"] as const)(
    "%s: never ended within 29.75 s", async (moment) => {
      let [checked, ends, soonest] = [0, 0, Infinity];
      for (const newcomers of [["B"], ["B", "C"], ["A", "B"]]) {
        for (const joined of moment === "before the first question" ? [-1] : [0, 3, 21, 27, 30]) {
          for (const stays of [0, 1, 2, 3, 4]) {
            for (let bits = 0; bits < 32; bits += 1) {
              for (const newRoom of [false, true]) {
                const c = one();
                let arrivedAt: number | undefined;
                const listed = newcomers.includes("A") ? [] : ["A"];
                c.set({ present: listed });
                let at = 0;
                const arrive = () => {
                  if (arrivedAt !== undefined) return;
                  arrivedAt = at;
                  if (newRoom) c.set({ sid: "r2" });
                  if (stays > 0) c.set({ present: [...listed, ...newcomers] });
                  newcomers.forEach((identity) => c.allowed(identity));
                };
                if (moment === "before the first question") arrive();
                if (moment === "during the question") c.set({ during: () => { if (at >= joined) arrive(); } });
                if (moment === "while the end waits for the row") c.set({ locking: arrive });
                const ended = await c.run(0, 150, (second) => {
                  at = second;
                  const index = (second - Math.max(joined, 0)) / 3;
                  if (moment === "between looks" && second >= joined) arrive();
                  c.set({ fails: index >= 0 && index < 5 && (bits & (1 << index)) !== 0 });
                  if (arrivedAt !== undefined && second >= arrivedAt + stays * 3) c.set({ present: listed });
                });
                checked += 1;
                expect(ended, "every lone call ends").toBeDefined();
                if (arrivedAt !== undefined) { ends += 1; soonest = Math.min(soonest, ended! - arrivedAt); }
              }
            }
          }
        }
      }
      console.log(`${moment}: ${checked} orders, ${ends} with an arrival, soonest end ${soonest} s after it`);
      expect(ends).toBeGreaterThan(100);
      expect(soonest).toBeGreaterThanOrEqual(29.75);
    }, 60_000);

  it("OBSERVED: a RETURN of 8.9 s together, two failed looks in it, saves nothing", async () => {
    const c = one();
    c.set({ present: ["A", "B"] });
    await c.run(-3, -3);
    c.set({ present: ["A"] });
    await c.run(0, 21);
    c.set({ present: ["A", "B"], fails: true });
    c.allowed("B"); // at 21.1 s
    await c.run(24, 27);
    c.set({ present: ["A"], fails: false }); // B left at 29.9 s
    const ended = await c.run(30, 100);
    console.log(`return at 21.1 s, together until 29.9 s, looks at 24 and 27 failed: ended at ${ended} s`);
    expect(ended).toBe(30);
  });
});
