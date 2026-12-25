import { describe, expect, it, vi } from "vitest";

import { createOccupancy, type Occupancy } from "./rooms/occupancy.js";
import type { Services } from "./services.js";

// T-041 S4d: the real loop over many orders of joins, leaves, failed looks and lock waits, with the lists, the row lock
// and the end simulated. The first sweep is the Astra reviewer's (F-T-041-861 round); the second adds failed questions
// around somebody's first arrival.
const fake = vi.hoisted(() => ({ locked: (): void => undefined, ended: false, sid: "r" }));
vi.mock("./calls/routes.js", () => ({
  lockCall: async () => { fake.locked(); return { call: {}, now: new Date(0) }; },
  finishCall: async () => { fake.ended = true; },
  callDeadline: () => Infinity,
}));
vi.mock("./db.js", () => ({ one: async () => ({ state: "accepted", room_sid: fake.sid }) }));
vi.mock("./delivery.js", () => ({
  change: async (_pool: unknown, operation: (db: unknown, deliver: unknown) => Promise<unknown>) =>
    operation({ query: async () => undefined }, () => undefined),
}));

const identities = (mask: number) => ["a", "b"].filter((_, index) => mask & (1 << index));

// One call over two people; bit 1 of a mask is "a", bit 2 is "b". `move` changes who is there and tells the loop about
// everybody who came in, as the join check does.
function room(occupancy: () => Occupancy, onList: () => void, down: () => boolean) {
  let current = 3;
  const move = (mask: number) => {
    for (const identity of identities(mask & ~current)) occupancy().arrived("c", identity);
    current = mask;
  };
  const services = {
    pool: { query: async () => ({ rows: [{ id: "c", room_sid: "r" }] }) },
    media: {
      rooms: async () => [{ name: "c" }],
      participants: async () => {
        if (down()) throw new Error("unknown");
        const list = identities(current).map((identity) => ({ identity, sid: identity }));
        onList();
        return list;
      },
    },
  } as unknown as Services;
  return { services, move, start: (mask: number) => { current = mask; }, here: () => current };
}

describe("occupancy orders", () => {
  it("never ends with two present at the decision, across swaps, a failed look, a restart, a new room and lock waits", async () => {
    let [checked, ends] = [0, 0];
    for (const variant of ["plain", "error", "restart", "repair", "late", "lock delay"]) {
      for (const old of [0, 1, 2]) {
        for (let bits = 0; bits < 256; bits += 1) {
          const next = [0, 2, 4, 6].map((shift) => (bits >> shift) & 3);
          let occupancy = createOccupancy();
          let [now, hooks] = [0, false];
          Object.assign(fake, { ended: false, sid: "r" });
          const call = room(() => occupancy, () => { if (hooks) call.move(next[1]!); },
            () => variant === "error" && now === 30_000);
          fake.locked = () => {
            call.move(next[3]!);
            if (variant === "repair") fake.sid = "r2";
            if (variant === "late") now += 3_001;
            if (variant === "lock delay") now += 1_900;
          };
          const at = (ms: number) => { now = ms; return occupancy.pass(call.services, () => now).catch(() => undefined); };
          await at(0);
          call.move(old);
          for (const second of [3, 12, 21, 27, 30]) await at(second * 1000);
          if (variant === "restart") occupancy = createOccupancy();
          call.move(next[0]!);
          hooks = true;
          const locked = fake.locked;
          fake.locked = () => { call.move(next[2]!); locked(); }; // after the answer, before the row
          await at(33_000);
          checked += 1;
          if (fake.ended) {
            ends += 1;
            const forbidden = next[0] === 3 || next[3] === 3 || ["restart", "repair", "late"].includes(variant);
            expect(forbidden, JSON.stringify({ variant, old, next })).toBe(false);
          }
        }
      }
    }
    expect(checked).toBe(4_608);
    expect(ends).toBeGreaterThan(0);
  }, 60_000);

  it("never ends within 30 s of somebody's first arrival, whatever looks fail around it", async () => {
    let [checked, ends] = [0, 0];
    // "b" comes for the first time around the look at `joined`, stays for one to three looks and leaves; each bit of
    // `failed` fails one of the four looks from `joined` on.
    for (const joined of [0, 21_000, 27_000]) {
      for (const moment of ["while the question is on its way", "after the answer"] as const) {
        for (const stays of [1, 2, 3]) {
          for (let failed = 0; failed < 16; failed += 1) {
            const occupancy = createOccupancy();
            let now = 0;
            let arrivedAt: number | undefined;
            Object.assign(fake, { ended: false, sid: "r", locked: () => undefined });
            const arrive = () => { arrivedAt = now; call.move(3); };
            const call = room(() => occupancy,
              () => { if (now === joined && moment === "while the question is on its way") arrive(); },
              () => now >= joined && now < joined + 12_000 && (failed & (1 << ((now - joined) / 3_000))) !== 0);
            call.start(1);
            for (now = 0; now <= joined + 45_000 && !fake.ended; now += 3_000) {
              if (now === joined + stays * 3_000) call.move(1);
              await occupancy.pass(call.services, () => now).catch(() => undefined);
              // A question that fails is answered by nobody: b is let in all the same.
              if (now === joined && arrivedAt === undefined) arrive();
              if (fake.ended) break;
            }
            checked += 1;
            if (fake.ended) {
              ends += 1;
              expect(now - arrivedAt!, JSON.stringify({ joined, moment, stays, failed })).toBeGreaterThanOrEqual(29_750);
            }
          }
        }
      }
    }
    expect(checked).toBe(288);
    expect(ends).toBeGreaterThan(0);
  }, 60_000);
});
