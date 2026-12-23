// T-041 S4d, Opus review round 1. The real loop with a stand-in pool: reaching pool.connect() means "this call is due".
import { afterEach, describe, expect, it, vi } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy, startOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";

const ROOM_TIMEOUT_MS = 2_000;

function standIn(ids: string[], participants: Media["participants"]) {
  const state = { due: 0, codes: [] as string[] };
  const services = {
    pool: {
      query: async () => ({ rows: ids.map((id) => ({ id, room_sid: `RM_${id}` })) }),
      connect: async () => { state.due += 1; throw new Error("due"); },
    },
    media: { rooms: async () => ids.map((name) => ({ name, sid: `RM_${name}`, metadata: "" })), participants },
    warnOccupancy: (code: string) => { state.codes.push(code); },
  } as unknown as Services;
  return { services, state };
}

describe("a connection that comes and goes", () => {
  // A stays. B is back for `up` seconds in every `cycle` seconds; looks every 3 s with a little jitter.
  async function secondsUntilDue(up: number, cycle: number, random: () => number, limit: number): Promise<number> {
    let now = 0;
    // Each return lasts exactly `up` seconds; the time between two returns varies by half around its mean.
    const returns: number[] = [];
    for (let start = random() * cycle; start < limit; start += up + (cycle - up) * (0.5 + random())) returns.push(start);
    const inRoom = () => returns.some((start) => now / 1000 >= start && now / 1000 < start + up);
    const { services, state } = standIn(["c"], async () =>
      (inRoom() || now === 0 ? ["a", "b"] : ["a"]).map((identity) => ({ identity, sid: identity })));
    const occupancy = createOccupancy();
    for (let look = 0; look * 3 <= limit; look += 1) {
      now = look === 0 ? 0 : look * 3_000 + random() * 40;
      await occupancy.pass(services, () => now).catch(() => undefined);
      if (state.due > 0) return now / 1000;
    }
    return Infinity;
  }

  it("prints how many such calls are ended within 2 and 10 minutes", async () => {
    let seed = 41; // Park-Miller, exact in doubles
    const random = () => { seed = (seed * 48_271) % 2_147_483_647; return seed / 2_147_483_647; };
    const lines: string[] = [];
    for (const [up, cycle] of [[1, 3], [1, 4], [1, 5], [2, 5], [2, 7], [1, 10], [2, 10], [3, 10], [3.1, 20], [5, 30]] as const) {
      const times: number[] = [];
      for (let run = 0; run < 200; run += 1) times.push(await secondsUntilDue(up, cycle, random, 600));
      const share = (limit: number) => `${Math.round(100 * times.filter((time) => time <= limit).length / times.length)}%`;
      lines.push(`back ${up} s in every ${cycle} s: ended within 2 min ${share(120)}, within 10 min ${share(600)}`);
    }
    console.log(lines.join("\n"));
    expect(lines).toHaveLength(10);
  }, 60_000);
});

it("F-T-041-846: `recovered` is logged only after LiveKit answered again", async () => {
  const ids = ["c"];
  const { services, state } = standIn(ids, async () => []);
  let down = true;
  services.media.rooms = async () => { if (down) throw new Error("LiveKit unreachable"); return []; };
  services.pool.query = (async () => ({ rows: ids.map((id) => ({ id, room_sid: "RM" })) })) as never;
  const occupancy = createOccupancy();
  await occupancy.pass(services, () => 0).catch(() => undefined);
  ids.length = 0; // the two people hang up; LiveKit is still down
  await occupancy.pass(services, () => 3_000);
  expect(down).toBe(true);
  down = false;
  expect(state.codes).toEqual(["call_occupancy_failed"]);
});

describe("rooms whose list never answers", () => {
  afterEach(() => { vi.useRealTimers(); });
  const hanging = () => new Promise<never>((_, reject) => { setTimeout(() => reject(new Error("timeout")), ROOM_TIMEOUT_MS); });

  it.each([1, 16, 32, 48])("%i of them: does one empty call beside them still come due within 5 minutes?", async (count) => {
    vi.useFakeTimers();
    const ids = [...Array.from({ length: count }, (_, i) => `h${i}`), "empty"];
    const { services, state } = standIn(ids, (id) => (id === "empty" ? Promise.resolve([]) : hanging()));
    const loop = startOccupancy(services, createOccupancy());
    let at = 0;
    for (; at < 300 && state.due === 0; at += 1) await vi.advanceTimersByTimeAsync(1_000);
    console.log(`${count} hanging rooms: ${state.due ? `due after ${at} s` : "never due"}; codes ${[...new Set(state.codes)].join(",")}`);
    const closed = loop.close();
    await vi.advanceTimersByTimeAsync(60_000);
    await closed;
  });

  it.each([8, 48])("F-T-041-844: closing the server while %i rooms hang waits at most one answer", async (count) => {
    vi.useFakeTimers();
    const { services } = standIn(Array.from({ length: count }, (_, i) => `h${i}`), hanging);
    const loop = startOccupancy(services, createOccupancy());
    await vi.advanceTimersByTimeAsync(10);
    let waited = -1;
    const from = performance.now();
    const closed = loop.close().then(() => { waited = performance.now() - from; });
    await vi.advanceTimersByTimeAsync(120_000);
    await closed;
    console.log(`${count} hanging rooms: close() took ${Math.round(waited)} ms`);
    expect(waited).toBeLessThanOrEqual(ROOM_TIMEOUT_MS);
  });
});
