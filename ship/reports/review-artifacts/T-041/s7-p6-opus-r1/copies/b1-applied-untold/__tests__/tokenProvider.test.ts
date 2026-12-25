import { ApiClient } from "../src/api/client";
import { ErrorBody } from "../src/api/errors";
import { RoomTokenError, createCallApi, type RoomToken } from "../src/calls/callApi";
import { createTokenProvider, JoinFailure, TOKEN_BACKOFF_MS, TOKEN_BUDGET_MS, TOKEN_MAX_ATTEMPTS } from "../src/calls/tokenProvider";
import { CALL_ID, FakeClock, elapse, settle, validToken } from "../test-support/callFakes";
import { TOKEN, jsonResponse } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

interface TokenCall {
  callId: string;
  signal: AbortSignal | undefined;
  resolve: (token: RoomToken) => void;
  reject: (error: unknown) => void;
}

type Outcome = { state: "pending" } | { state: "ok"; value: RoomToken } | { state: "failed"; error: unknown };

function setup() {
  const clock = new FakeClock();
  const tokenCalls: TokenCall[] = [];
  const abort = new AbortController();
  const provider = createTokenProvider({
    callId: CALL_ID,
    fetchToken: (callId, signal) => {
      const wait = deferred<RoomToken>();
      tokenCalls.push({ callId, signal, resolve: wait.resolve, reject: wait.reject });
      return wait.promise;
    },
    now: clock.now,
    setTimer: clock.setTimer,
    signal: abort.signal,
  });
  const outcome: { current: Outcome } = { current: { state: "pending" } };
  const run = (): void => {
    provider().then(
      (value) => {
        outcome.current = { state: "ok", value };
      },
      (error: unknown) => {
        outcome.current = { state: "failed", error };
      },
    );
  };
  return { clock, tokenCalls, abort, outcome, run, provider };
}

const http = (status: number, code: RoomTokenError["code"] = "internal", retryAfterSeconds: number | null = null) =>
  new RoomTokenError("http", status, code, retryAfterSeconds);
const failure = (outcome: Outcome): JoinFailure => {
  if (outcome.state !== "failed" || !(outcome.error instanceof JoinFailure)) throw new Error(`expected a JoinFailure, got ${outcome.state}`);
  return outcome.error;
};

describe("token provider: acquisition and bounded provisioning retries (design: Token acquisition)", () => {
  test("pins the policy constants: 10 s budget, four attempts, delays of one, two and four seconds", () => {
    expect(TOKEN_BUDGET_MS).toBe(10_000);
    expect(TOKEN_MAX_ATTEMPTS).toBe(4);
    expect(TOKEN_BACKOFF_MS).toEqual([1000, 2000, 4000]);
  });

  test("fetches immediately and resolves with the token; no timers remain", async () => {
    const t = setup();
    t.run();
    await settle();
    expect(t.tokenCalls).toHaveLength(1);
    expect(t.tokenCalls[0]?.callId).toBe(CALL_ID);
    const token = validToken(t.clock.now());
    t.tokenCalls[0]?.resolve(token);
    await settle();
    expect(t.outcome.current).toEqual({ state: "ok", value: token });
    expect(t.clock.pendingTimers()).toBe(0);
  });

  test("is lazy: nothing is fetched until the media adapter asks for the credentials", async () => {
    const t = setup();
    await settle();
    t.clock.advance(5000);
    expect(t.tokenCalls).toHaveLength(0);
  });

  test("the ten second budget runs from creation (entry to joining), not from the first request", async () => {
    const t = setup();
    t.clock.advance(6000);
    t.run();
    await settle();
    t.tokenCalls[0]?.reject(http(503));
    await settle();
    t.clock.advance(1000);
    await settle();
    expect(t.tokenCalls).toHaveLength(2);
    t.clock.advance(2999);
    await settle();
    expect(t.tokenCalls[1]?.signal?.aborted).toBe(false);
    t.clock.advance(1);
    await settle();
    expect(t.tokenCalls[1]?.signal?.aborted).toBe(true);
    expect(failure(t.outcome.current).reason).toBe("connection_error");
  });

  test("concurrent and repeated asks share one acquisition and one token", async () => {
    const t = setup();
    const first = t.provider();
    const second = t.provider();
    await settle();
    expect(t.tokenCalls).toHaveLength(1);
    const token = validToken(t.clock.now());
    t.tokenCalls[0]?.resolve(token);
    await expect(first).resolves.toBe(token);
    await expect(second).resolves.toBe(token);
    await expect(t.provider()).resolves.toBe(token);
    expect(t.tokenCalls).toHaveLength(1);
  });

  test("asked for after the budget is already spent, it makes no request at all", async () => {
    const t = setup();
    t.clock.advance(TOKEN_BUDGET_MS);
    t.run();
    await settle();
    expect(t.tokenCalls).toHaveLength(0);
    expect(failure(t.outcome.current).reason).toBe("connection_error");
  });

  test("asked for after the slot was aborted, a cached token is dropped, not handed out", async () => {
    const t = setup();
    t.run();
    await settle();
    t.tokenCalls[0]?.resolve(validToken(t.clock.now()));
    await settle();
    expect(t.outcome.current.state).toBe("ok");
    t.abort.abort();
    await expect(t.provider()).rejects.toMatchObject({ name: "AbortError" });
  });

  test("a failed acquisition stays failed: asking again makes no new request", async () => {
    const t = setup();
    t.run();
    await settle();
    t.tokenCalls[0]?.reject(http(404, "not_found"));
    await settle();
    await expect(t.provider()).rejects.toBeInstanceOf(JoinFailure);
    expect(t.tokenCalls).toHaveLength(1);
  });

  test("a cached token that expired while audio was being prepared is refused, never handed to the SDK", async () => {
    const t = setup();
    t.run();
    await settle();
    t.tokenCalls[0]?.resolve(validToken(t.clock.now(), 30_000));
    await settle();
    t.clock.advance(30_000);
    await expect(t.provider()).rejects.toMatchObject({ reason: "connection_error" });
    expect(t.tokenCalls).toHaveLength(1);
  });

  test("retries a provisioning 503 after one second and not before", async () => {
    const t = setup();
    t.run();
    await settle();
    t.tokenCalls[0]?.reject(http(503));
    await settle();
    t.clock.advance(999);
    await settle();
    expect(t.tokenCalls).toHaveLength(1);
    t.clock.advance(1);
    await settle();
    expect(t.tokenCalls).toHaveLength(2);
    t.tokenCalls[1]?.resolve(validToken(t.clock.now()));
    await settle();
    expect(t.outcome.current.state).toBe("ok");
  });

  test("backs off one, two then four seconds and succeeds on the fourth attempt", async () => {
    const t = setup();
    const startedAt = t.clock.now();
    t.run();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await settle();
      t.tokenCalls[attempt]?.reject(http(503));
      await settle();
      t.clock.advance(TOKEN_BACKOFF_MS[attempt] as number);
    }
    await settle();
    expect(t.tokenCalls).toHaveLength(4);
    expect(t.clock.now() - startedAt).toBe(7000);
    t.tokenCalls[3]?.resolve(validToken(t.clock.now()));
    await settle();
    expect(t.outcome.current.state).toBe("ok");
  });

  test("gives up after four failed attempts: one connection_error, no fifth fetch, no timers", async () => {
    const t = setup();
    t.run();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await settle();
      t.tokenCalls[attempt]?.reject(http(503));
      await settle();
      t.clock.advance(TOKEN_BACKOFF_MS[attempt] ?? 0);
    }
    await settle();
    expect(t.tokenCalls).toHaveLength(4);
    expect(failure(t.outcome.current).reason).toBe("connection_error");
    expect(t.clock.pendingTimers()).toBe(0);
  });

  test.each([500, 502, 503, 504])("retries a transient %i", async (status) => {
    const t = setup();
    t.run();
    await settle();
    t.tokenCalls[0]?.reject(http(status));
    await settle();
    t.clock.advance(1000);
    await settle();
    expect(t.tokenCalls).toHaveLength(2);
  });

  test("retries a transport failure", async () => {
    const t = setup();
    t.run();
    await settle();
    t.tokenCalls[0]?.reject(new RoomTokenError("network"));
    await settle();
    t.clock.advance(1000);
    await settle();
    expect(t.tokenCalls).toHaveLength(2);
  });

  test.each([
    ["not found", http(404, "not_found")],
    ["conflict", http(409, "conflict")],
    ["not accepted", http(409, "not_accepted")],
    ["invalid request", http(400, "invalid_request")],
    ["unauthorized", http(401, "unauthorized")],
    ["a malformed reply", new RoomTokenError("invalid_response", 200, "invalid_response")],
    ["a local invalid id", new RoomTokenError("invalid_input")],
    ["a lifetime violation", new RoomTokenError("lifetime")],
    ["a signaling policy violation", new RoomTokenError("policy")],
    ["an unexpected error", new Error("boom")],
  ])("treats %s as terminal: one fetch, no retry", async (_name, error) => {
    const t = setup();
    t.run();
    await settle();
    t.tokenCalls[0]?.reject(error);
    await settle();
    await elapse(t.clock, 20_000);
    await settle();
    expect(t.tokenCalls).toHaveLength(1);
    expect(failure(t.outcome.current).reason).toBe("connection_error");
  });

  // F-T-041-781: a 403 is a call that is over for us, and no code may make a block read unlike a hang-up.
  test.each([...ErrorBody.shape.error.options.flatMap((group) => [...group.options]), "a_code_from_a_newer_server"])(
    "treats a 403 %s from the token route as an ended call: one request, no retry",
    async (code) => {
      const fetchImpl = jest.fn(async () => jsonResponse({ error: code }, 403));
      const api = createCallApi(new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl }), { environment: "staging" });
      const clock = new FakeClock();
      const provider = createTokenProvider({ callId: CALL_ID, fetchToken: api.fetchRoomToken, now: clock.now, setTimer: clock.setTimer, signal: new AbortController().signal });
      await expect(provider()).rejects.toMatchObject({ reason: "ended" });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    },
  );

  describe("429", () => {
    test("retries after the Retry-After delay when it is greater than the scheduled backoff", async () => {
      const t = setup();
      t.run();
      await settle();
      t.tokenCalls[0]?.reject(http(429, "rate_limited", 3));
      await settle();
      t.clock.advance(2999);
      await settle();
      expect(t.tokenCalls).toHaveLength(1);
      t.clock.advance(1);
      await settle();
      expect(t.tokenCalls).toHaveLength(2);
    });

    test("keeps the scheduled backoff when the hint is smaller", async () => {
      const t = setup();
      t.run();
      await settle();
      t.tokenCalls[0]?.reject(http(429, "rate_limited", 0));
      await settle();
      t.clock.advance(999);
      await settle();
      expect(t.tokenCalls).toHaveLength(1);
      t.clock.advance(1);
      await settle();
      expect(t.tokenCalls).toHaveLength(2);
    });

    test("with no valid hint the attempt ends with the fixed rate-limit notice and never retries", async () => {
      const t = setup();
      t.run();
      await settle();
      t.tokenCalls[0]?.reject(http(429, "rate_limited", null));
      await settle();
      await elapse(t.clock, 20_000);
      await settle();
      expect(t.tokenCalls).toHaveLength(1);
      expect(failure(t.outcome.current).reason).toBe("rate_limited");
    });

    test("a hint that starts the retry exactly at the budget is refused; one second less is honoured", async () => {
      const refused = setup();
      refused.run();
      await settle();
      refused.tokenCalls[0]?.reject(http(429, "rate_limited", 10));
      await settle();
      await elapse(refused.clock, 20_000);
      await settle();
      expect(refused.tokenCalls).toHaveLength(1);
      expect(failure(refused.outcome.current).reason).toBe("rate_limited");

      const honoured = setup();
      honoured.run();
      await settle();
      honoured.tokenCalls[0]?.reject(http(429, "rate_limited", 9));
      await settle();
      honoured.clock.advance(9000);
      await settle();
      expect(honoured.tokenCalls).toHaveLength(2);
    });

    test("a hint beyond the budget ends with the rate-limit notice without sleeping", async () => {
      const t = setup();
      t.run();
      await settle();
      t.tokenCalls[0]?.reject(http(429, "rate_limited", 3600));
      await settle();
      expect(failure(t.outcome.current).reason).toBe("rate_limited");
      expect(t.clock.pendingTimers()).toBe(0);
    });

    test("a 429 on the last attempt ends with the rate-limit notice", async () => {
      const t = setup();
      t.run();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await settle();
        t.tokenCalls[attempt]?.reject(http(503));
        await settle();
        t.clock.advance(TOKEN_BACKOFF_MS[attempt] as number);
      }
      await settle();
      t.tokenCalls[3]?.reject(http(429, "rate_limited", 0));
      await settle();
      expect(t.tokenCalls).toHaveLength(4);
      expect(failure(t.outcome.current).reason).toBe("rate_limited");
    });
  });

  describe("budget", () => {
    test("no retry starts at or beyond ten seconds from entry, counting time spent in flight", async () => {
      const t = setup();
      t.run();
      await settle();
      t.clock.advance(4000);
      t.tokenCalls[0]?.reject(http(503));
      await settle();
      t.clock.advance(1000);
      await settle();
      expect(t.tokenCalls).toHaveLength(2); // second attempt at 5 s
      t.clock.advance(4000);
      t.tokenCalls[1]?.reject(http(503)); // fails at 9 s; the 2 s backoff would start at 11 s
      await settle();
      await elapse(t.clock, 20_000);
      await settle();
      expect(t.tokenCalls).toHaveLength(2);
      expect(failure(t.outcome.current).reason).toBe("connection_error");
    });

    test("a backoff that would start exactly at the budget is refused", async () => {
      const t = setup();
      t.run();
      await settle();
      t.tokenCalls[0]?.reject(http(503));
      await settle();
      t.clock.advance(1000);
      await settle();
      t.clock.advance(7000);
      t.tokenCalls[1]?.reject(http(503)); // 8 s: the 2 s backoff would start at exactly 10 s
      await settle();
      await elapse(t.clock, 20_000);
      await settle();
      expect(t.tokenCalls).toHaveLength(2);
      expect(failure(t.outcome.current).reason).toBe("connection_error");
    });

    test("a request that never answers is aborted at the end of the budget and ends the attempt", async () => {
      const t = setup();
      t.run();
      await settle();
      t.clock.advance(TOKEN_BUDGET_MS - 1);
      await settle();
      expect(t.tokenCalls[0]?.signal?.aborted).toBe(false);
      expect(t.outcome.current.state).toBe("pending");
      t.clock.advance(1);
      await settle();
      expect(t.tokenCalls[0]?.signal?.aborted).toBe(true);
      expect(failure(t.outcome.current).reason).toBe("connection_error");
      expect(t.tokenCalls).toHaveLength(1);
    });

    test("a later request is bounded by the REMAINING budget, not a fresh ten seconds", async () => {
      const t = setup();
      t.run();
      await settle();
      t.tokenCalls[0]?.reject(http(503));
      await settle();
      t.clock.advance(1000);
      await settle();
      expect(t.tokenCalls).toHaveLength(2);
      t.clock.advance(8999);
      await settle();
      expect(t.tokenCalls[1]?.signal?.aborted).toBe(false);
      t.clock.advance(1);
      await settle();
      expect(t.tokenCalls[1]?.signal?.aborted).toBe(true);
      expect(failure(t.outcome.current).reason).toBe("connection_error");
    });

    test("a late answer to an aborted request is dropped: no credentials used", async () => {
      const t = setup();
      t.run();
      await settle();
      t.clock.advance(TOKEN_BUDGET_MS);
      await settle();
      t.tokenCalls[0]?.resolve(validToken(t.clock.now()));
      await settle();
        expect(failure(t.outcome.current).reason).toBe("connection_error");
    });
  });

  describe("teardown of the slot (abort signal)", () => {
    test("aborting during the retry delay cancels the timer and sends no further request", async () => {
      const t = setup();
      t.run();
      await settle();
      t.tokenCalls[0]?.reject(http(503));
      await settle();
      expect(t.clock.pendingTimers()).toBeGreaterThan(0);
      t.abort.abort();
      await settle();
      expect(t.clock.pendingTimers()).toBe(0);
      await elapse(t.clock, 20_000);
      await settle();
      expect(t.tokenCalls).toHaveLength(1);
        expect(t.outcome.current.state).toBe("failed");
      expect(t.outcome.current.state === "failed" && t.outcome.current.error instanceof JoinFailure).toBe(false);
    });

    test("aborting while a request is in flight aborts it and drops a late token", async () => {
      const t = setup();
      t.run();
      await settle();
      t.abort.abort();
      await settle();
      expect(t.tokenCalls[0]?.signal?.aborted).toBe(true);
      t.tokenCalls[0]?.resolve(validToken(t.clock.now()));
      await settle();
        expect(t.clock.pendingTimers()).toBe(0);
    });

    test("an already aborted signal makes no request at all", async () => {
      const t = setup();
      t.abort.abort();
      t.run();
      await settle();
      expect(t.tokenCalls).toHaveLength(0);
      });
  });

  test("credentials that are already expired at receipt are refused", async () => {
    const t = setup();
    t.run();
    await settle();
    t.tokenCalls[0]?.resolve(validToken(t.clock.now(), 0));
    await settle();
    expect(failure(t.outcome.current).reason).toBe("connection_error");
  });
});
