import type { PoolClient } from "pg";
import { expect, it, vi } from "vitest";
import { deadlineAfter } from "./deadline.js";
import { authenticate } from "./routes.js";

it.each([300, undefined])("caller-owned SELECT has a client expiry (budget %s)", async (budget) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  try {
    const client = { query: vi.fn(() => new Promise<never>(() => {})), release: vi.fn() };
    const outcomes: unknown[] = [];
    void authenticate(client as unknown as PoolClient, "yr1_" + "a".repeat(43),
      budget === undefined ? undefined : deadlineAfter(budget)).catch(error => outcomes.push(error));
    await vi.advanceTimersByTimeAsync((budget ?? 1750) + 10);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.release).not.toHaveBeenCalled();
    expect(outcomes[0]).toMatchObject({ status: 503, code: "internal" });
  } finally {
    vi.useRealTimers();
  }
});
