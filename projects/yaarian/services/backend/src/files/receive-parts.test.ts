// T-056 A6: the places and the reading of a body, on a plain stream. The clock is the test's, the values are real.
import { PassThrough } from "node:stream";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPlaces, readBody, UPLOAD_TIMES } from "./receive-parts.js";

describe("T-056 A6: the values", () => {
  it("are these where nothing shortens them", () => {
    expect(UPLOAD_TIMES).toEqual({ stageMs: 5_000, sumMs: 10_000, graceMs: 3_000, tickMs: 1_000, bytesPerSecond: 20_000,
      cutMs: 1_000, totalMs: 45_000 });
  });
});

describe("T-056 A6: the places", () => {
  it("gives one place to a person and four to the server, each freed once", () => {
    const places = createPlaces();
    const mine = places.take("a")!;
    expect([places.take("a"), ...["b", "c", "d"].map((who) => places.take(who) !== undefined), places.take("e")])
      .toEqual([undefined, true, true, true, undefined]);
    mine.release();
    expect(places.take("a")).toBeDefined();
    mine.release();
    expect([places.taken, mine.held]).toEqual([4, false]);
  });
});

describe("T-056 A6: the reading of a body", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  // What has become of the reading: still running, the body's length, or the refusal.
  function read(body = new PassThrough()) {
    const state = { now: "reading" as string };
    readBody(body, UPLOAD_TIMES).then((bytes) => { state.now = `read ${bytes.length}`; },
      (error: { status: number }) => { state.now = `${error.status}`; });
    return { body, state };
  }
  const second = async () => { await vi.advanceTimersByTimeAsync(1_000); };

  it("gives a body that comes just above the speed", async () => {
    const { body, state } = read();
    for (let n = 0; n < 20; n++) {
      body.write(Buffer.alloc(23_000, 1));
      await second();
    }
    body.end();
    await second();
    expect(state.now).toBe("read 460000");
  });

  // 10 kB/s is under 20 kB/s counted from the third second on as soon as six seconds have passed.
  it.each([["a body at half the speed", 10_000, 0, 6], ["a body that stops at once", 0, 0, 3],
    ["what had come before the reading, counted", 0, 40_000, 5]])("refuses %s, not earlier", async (_n, rate, early, at) => {
    const body = new PassThrough();
    if (early) body.write(Buffer.alloc(early, 1));
    const { state } = read(body);
    for (let n = 1; n < at; n++) {
      if (rate) body.write(Buffer.alloc(rate, 1));
      await second();
    }
    expect(state.now).toBe("reading");
    if (rate) body.write(Buffer.alloc(rate, 1));
    await second();
    expect(state.now).toBe("408");
    // Nothing collects what still comes (F-T-056-524).
    expect([vi.getTimerCount(), body.listenerCount("data")]).toEqual([0, 0]);
  });

  it.each(["during the reading", "before it began"])("ends for a phone that left %s", async (when) => {
    const body = new PassThrough();
    if (when === "before it began") body.destroy();
    const { state } = read(body);
    body.destroy();
    await second();
    expect([state.now, vi.getTimerCount()]).toEqual(["400", 0]);
  });
});
