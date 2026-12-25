// T-041 S5c3 (F-T-041-1081, 1301, 1321; D-431): who has arrived is remembered for the call, the count of the 30 seconds
// stays with the room. The loop alone, on a clock of its own: no database and no LiveKit. "Due" is the look at which it
// goes to end the call.
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { createOccupancy } from "./rooms/occupancy.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

vi.mock("./rooms/occupancy.js", { spy: true });

// One accepted call. Unless a test says otherwise, nobody is in it at any look: every visit is over before the next one.
function world() {
  const occupancy = createOccupancy();
  let sid: string | null = "r1";
  let live = true;
  let due = false;
  let down = false;
  let inside: string[] = [];
  let during = (): void => undefined;
  const services = {
    pool: {
      query: async () => ({ rows: live ? [{ id: "c", room_sid: sid }] : [] }),
      connect: async () => { due = true; throw new Error("due"); },
    },
    media: {
      rooms: async () => { if (down) throw new Error("LiveKit"); return sid ? [{ name: "c" }] : []; },
      // The answer is read first, so that what happens during the question is not in it.
      participants: async () => {
        const answer = inside.map((identity) => ({ identity }));
        const then = during;
        during = () => undefined;
        then();
        return answer;
      },
    },
  } as unknown as Services;
  const look = async (second: number) => {
    due = false;
    await occupancy.pass(services, () => second * 1000).catch(() => undefined);
    return due;
  };
  return {
    look,
    visit: (who: string) => occupancy.arrived("c", who),
    room: (next: string | null) => { sid = next; },
    listed: (next: boolean) => { live = next; },
    silent: (next: boolean) => { down = next; },
    inside: (...next: string[]) => { inside = next; },
    // Once, while the next question is on its way.
    during: (action: () => void) => { during = action; },
    // Looks every 3 seconds from `second` on, and says when the call is due.
    async dueAt(second: number) {
      for (let at = second; at <= 150; at += 3) if (await look(at)) return at;
      return Infinity;
    },
  };
}

async function looks(w: ReturnType<typeof world>, from: number, to: number) {
  for (let second = from; second <= to; second += 3) expect(await w.look(second)).toBe(false);
}

describe("T-041 S5c3 who has arrived in a call", () => {
  it("is not forgotten by a look while the room is being made: a return does not begin the 30 s anew (1301)", async () => {
    const w = world();
    w.room(null);
    await looks(w, 0, 0);
    w.room("r1");
    w.visit("a");
    await looks(w, 3, 30);
    w.visit("a");
    expect(await w.dueAt(33)).toBe(33);
  });

  it.each([["a return moves nothing", "a", 42], ["somebody new begins it anew", "b", 60]] as const)(
    "counts the 30 s with the new room, where %s", async (_what, who, expected) => {
      const w = world();
      w.visit("a");
      await looks(w, 0, 9);
      w.room("r2");
      await looks(w, 12, 27);
      w.visit(who);
      expect(await w.dueAt(30)).toBe(expected);
    });

  it.each([["after a look", true], ["before any look", false]] as const)(
    "is forgotten when the call ends, for an arrival %s", async (_when, looked) => {
      const w = world();
      w.visit("a");
      if (looked) await looks(w, 0, 0);
      w.listed(false);
      await looks(w, 3, 3);
      w.listed(true);
      await looks(w, 6, 27);
      w.visit("a"); // as somebody new
      expect(await w.dueAt(30)).toBe(60);
    });

  it("starts no wait with an answer that misses somebody just let into the new room, also after a silence (1441)", async () => {
    const w = world();
    w.visit("a");
    w.visit("b");
    await looks(w, 0, 0);
    w.room("r2");
    w.inside("a");
    await looks(w, 3, 6); // a wait runs in the new room
    w.silent(true);
    await looks(w, 9, 18); // and is too old after this
    w.silent(false);
    w.during(() => w.visit("b"));
    await looks(w, 21, 21);
    expect(await w.dueAt(24)).toBe(54);
  });

  it("keeps the wait that runs in the new room when somebody returns during a question (1442)", async () => {
    const w = world();
    w.visit("a");
    await looks(w, 0, 3);
    w.room("r2");
    await looks(w, 6, 12);
    w.during(() => w.visit("a"));
    expect(await w.dueAt(15)).toBe(36);
  });

  it("ends 2,000 seeded schedules with a late or replaced room 30 s after the last new arrival or room, not later", async () => {
    let seed = 41_105;
    const below = (n: number) => ((seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0) >>> 16) % n;
    for (let run = 0; run < 2_000; run++) {
      const w = world();
      const ready = 3 * below(4);
      const replaced = below(2) ? ready + 3 * (1 + below(12)) : -1;
      const seen = new Set<string>();
      let since = 0;
      if (ready > 0) w.room(null);
      for (let second = 0; ; second += 3) {
        if (second === ready) { w.room("r1"); since = second; }
        if (second === replaced) { w.room("r2"); since = second; }
        if (second >= ready && second < 60 && below(3) === 0) {
          const who = below(2) ? "a" : "b";
          w.visit(who);
          if (!seen.has(who)) { seen.add(who); since = second; }
        }
        const due = await w.look(second);
        expect([run, second, due]).toEqual([run, second, second - since >= 30]);
        if (due) break;
      }
    }
  });
});

describe.skipIf(skipDbTests)("T-041 S5c3 the loop's memory needs the loop (requires compose)", () => {
  it.each([[false, 0], [true, 1]])("with maintenance %s it is made %i times (1321)", async (maintenance, made) => {
    const suite = await isolatedDatabase();
    try {
      vi.mocked(createOccupancy).mockClear();
      const app = buildApp({ config: { ...suite.config, CALL_OCCUPANCY_ENABLED: true }, pool: suite.pool, maintenance,
        redisPrefix: suite.redisPrefix });
      await app.close();
      expect(createOccupancy).toHaveBeenCalledTimes(made);
    } finally {
      await suite.close();
    }
  }, 20_000);
});
