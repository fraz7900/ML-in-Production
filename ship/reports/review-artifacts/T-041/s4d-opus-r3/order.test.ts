// T-041 S4d, Opus review round 2: "calls that may be due are asked last". The real loop on its real timer (fake clock), a
// stand-in pool: reaching pool.connect() means that this call's end began; it is then taken as ended.
import { afterEach, describe, expect, it, vi } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy, startOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { useBackend } from "./stubs.js";

const TIMEOUT_MS = 2_000;
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const hang = async (): Promise<never> => { await sleep(TIMEOUT_MS); throw new Error("timeout"); };

function server(ids: string[], participants: Media["participants"]) {
  const ended = new Map<string, number>();
  const codes: string[] = [];
  const from = performance.now();
  let endTakes = 5;
  const live = () => ids.filter((id) => !ended.has(id));
  useBackend({
    change: async (operation) => { // the clean-up runs only after an end
      const before = ended.size;
      const result = await operation({ query: async () => undefined }, () => undefined);
      await sleep(ended.size > before ? endTakes : 2);
      return result;
    },
    lockCall: async (_db, id) => ({ call: { id }, now: new Date(0) }),
    current: async (_db, id) => ({ state: "accepted", room_sid: `RM_${id}` }),
    finishCall: async (_db, { id }) => { ended.set(id, Math.round((performance.now() - from) / 1000)); },
  });
  const services = {
    pool: { query: async () => ({ rows: live().map((id) => ({ id, room_sid: `RM_${id}` })) }) },
    media: { rooms: async () => live().map((name) => ({ name, sid: `RM_${name}`, metadata: "" })), participants },
    warnOccupancy: (code: string) => { codes.push(code); },
  } as unknown as Services;
  return { services, ended, codes, cleanUpTakes: (ms: number) => { endTakes = ms; } };
}
const list = (...identities: string[]) => identities.map((identity) => ({ identity, sid: identity }));

describe("one empty call beside rooms that hang", () => {
  afterEach(() => { vi.useRealTimers(); });

  // The rooms answer "one person" for 9 s; then their node hangs. The empty call is on a healthy node.
  const run = async (hanging: number, aloneBefore: boolean) => {
    vi.useFakeTimers();
    let stuck = false;
    const ids = ["empty", ...Array.from({ length: hanging }, (_, i) => `h${i}`)];
    const s = server(ids, async (id) => {
      if (id === "empty") { await sleep(5); return []; }
      if (stuck) return hang();
      await sleep(5);
      return aloneBefore ? list("a") : list("a", "b");
    });
    const loop = startOccupancy(s.services, createOccupancy());
    await vi.advanceTimersByTimeAsync(10_000);
    stuck = true;
    await vi.advanceTimersByTimeAsync(600_000);
    const closed = loop.close();
    await vi.advanceTimersByTimeAsync(20_000);
    await closed;
    console.log(`${hanging} rooms hang, ${aloneBefore ? "one person" : "two people"} in each before: the empty call ended at ${s.ended.get("empty") ?? "never (10 min)"} s; codes ${[...new Set(s.codes)].join(",")}`);
    return s.ended.get("empty");
  };

  it.each([7, 8, 16, 24, 32])("control: %i rooms that had two people", async (count) => {
    expect(await run(count, false)).toBeLessThanOrEqual(60);
  });
  it.each([7, 8, 15, 16, 24, 32])("F-T-041-881: %i rooms that had one person", async (count) => {
    expect(await run(count, true)).toBeLessThanOrEqual(60);
  });
});

describe("F-T-041-882: passes just under the 10 s of the slow warning", () => {
  afterEach(() => { vi.useRealTimers(); });

  // One empty call; the whole pass takes `seconds` (the room list is slow, as with many calls).
  it.each([5, 8, 8.9, 9.1, 9.5, 9.9, 10.1])("a pass of %f s: ended, or at least a warning", async (seconds) => {
    vi.useFakeTimers();
    const s = server(["empty"], async () => []);
    const rooms = s.services.media.rooms;
    s.services.media.rooms = async (names) => { await sleep(seconds * 1000); return rooms(names); };
    const loop = startOccupancy(s.services, createOccupancy());
    await vi.advanceTimersByTimeAsync(600_000);
    const closed = loop.close();
    await vi.advanceTimersByTimeAsync(20_000);
    await closed;
    console.log(`passes of ${seconds} s: ended at ${s.ended.get("empty") ?? "never (10 min)"} s; codes ${[...new Set(s.codes)].join(",") || "none"}`);
    expect(s.ended.size + s.codes.length).toBeGreaterThan(0);
  });
});

describe("round 3: the longest wait last", () => {
  afterEach(() => { vi.useRealTimers(); });

  // Rooms that answer "one person" only every n-th time and hang in between, so their waits last and grow with the empty
  // call's; `head` seconds before the empty call starts. Ends of theirs are allowed.
  const flapping = async (count: number, every: number, head: number, pairs: boolean) => {
    vi.useFakeTimers();
    const looks = new Map<string, number>();
    const ids = Array.from({ length: count }, (_, i) => `f${i}`);
    const s = server(ids, async (id) => {
      if (id === "empty") { await sleep(5); return []; }
      const look = (looks.get(id) ?? Number(id.slice(1)) % every) + 1;
      looks.set(id, look);
      if (look % every !== 0) return hang();
      await sleep(5);
      return pairs && look % (every * 4) === 0 ? list("a", "b") : list("a");
    });
    const loop = startOccupancy(s.services, createOccupancy());
    await vi.advanceTimersByTimeAsync(head * 1000 + 100);
    ids.unshift("empty");
    await vi.advanceTimersByTimeAsync(300_000);
    const closed = loop.close();
    await vi.advanceTimersByTimeAsync(20_000);
    await closed;
    const waited = (s.ended.get("empty") ?? Infinity) - head;
    console.log(`${count} rooms answer every ${every}. time, ${head} s head start, ${pairs ? "now and then two people" : "one person"}: the empty call ended after ${waited} s; ${[...new Set(s.codes)].join(",")}`);
    return waited;
  };
  for (const every of [2, 3]) for (const head of [0, 20]) for (const pairs of [false, true]) {
    it.each([8, 16, 24, 40])(`%i flapping rooms, every ${every}, head ${head}, pairs ${pairs}: the empty call ends`, async (count) => {
      expect(await flapping(count, every, head, pairs)).toBeLessThan(120);
    });
  }
});

describe("many calls due together", () => {
  afterEach(() => { vi.useRealTimers(); });

  it.each([[20, 20, 5], [40, 400, 50], [40, 1_900, 50], [100, 100, 50], [20, 100, 4_000]])(
    "%i empty calls, answers of %i ms, clean-up of %i ms: all end", async (count, answers, cleanUp) => {
      vi.useFakeTimers();
      const s = server(Array.from({ length: count }, (_, i) => `c${i}`), async () => { await sleep(answers); return []; });
      s.cleanUpTakes(cleanUp);
      const loop = startOccupancy(s.services, createOccupancy());
      await vi.advanceTimersByTimeAsync(600_000);
      const closed = loop.close();
      await vi.advanceTimersByTimeAsync(20_000);
      await closed;
      const times = [...s.ended.values()].sort((a, b) => a - b);
      console.log(`${count} calls, answers ${answers} ms, clean-up ${cleanUp} ms: ${times.length} ended, first ${times[0]} s, last ${times.at(-1)} s; codes ${[...new Set(s.codes)].join(",")}`);
      expect(times).toHaveLength(count);
    });
});
