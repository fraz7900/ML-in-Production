import { ringSecondsLeft, ringView, startRingCountdown } from "../src/viewmodel/ring";
import { makeCall } from "../test-support/fixtures";

const START = Date.parse("2026-12-16T12:00:00.000Z");

describe("ring countdown", () => {
  afterEach(() => jest.useRealTimers());

  it("counts down to ringExpiresAt, not to a fixed window", () => {
    const sixty = makeCall();
    const ninety = makeCall({ ringExpiresAt: "2026-12-16T12:01:30.000Z" });
    const twenty = makeCall({ ringExpiresAt: "2026-12-16T12:00:20.000Z" });
    expect(ringSecondsLeft(sixty, START)).toBe(60);
    expect(ringSecondsLeft(ninety, START)).toBe(90);
    expect(ringSecondsLeft(twenty, START)).toBe(20);
  });

  it("rounds up and never goes below zero", () => {
    const call = makeCall();
    expect(ringSecondsLeft(call, START + 59_001)).toBe(1);
    expect(ringSecondsLeft(call, START + 60_000)).toBe(0);
    expect(ringSecondsLeft(call, START + 90_000)).toBe(0);
  });

  it("ticks down with fake timers and ends on the expired view", () => {
    jest.useFakeTimers({ now: START });
    const views: string[] = [];
    const stop = startRingCountdown(makeCall(), (view) => views.push(`${view.phase}:${view.secondsLeft}`));
    expect(views[0]).toBe("ringing:60");
    jest.advanceTimersByTime(30_000);
    expect(views.at(-1)).toBe("ringing:30");
    jest.advanceTimersByTime(30_000);
    expect(views.at(-1)).toBe("expired:0");
    stop();
    const count = views.length;
    jest.advanceTimersByTime(5_000);
    expect(views).toHaveLength(count);
  });

  it("shows the expired UI once the window passes, or when the call is no longer ringing", () => {
    expect(ringView(makeCall(), START + 61_000)).toEqual({
      phase: "expired",
      secondsLeft: 0,
      label: "The call wasn't answered in time",
    });
    expect(ringView(makeCall({ state: "expired" }), START).phase).toBe("expired");
    expect(ringView(makeCall(), START).label).toBe("Ringing… 60s");
  });
});
