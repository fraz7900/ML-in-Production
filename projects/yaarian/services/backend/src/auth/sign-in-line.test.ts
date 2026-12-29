// T-056, D-614 and D-616: one waiting line in front of the sign-in, people the server has seen first.
import { randomBytes } from "node:crypto";
import { getEventListeners } from "node:events";
import { connect } from "node:net";
import { inspect } from "node:util";

import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { idleMedia } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { HttpError } from "../http.js";
import { deadlineAfter } from "./deadline.js";
import { digest } from "./replace.js";
import { viewer } from "./routes.js";
import { Revocations } from "./revocations.js";
import { SIGN_IN_LINE, SignInLine } from "./sign-in-line.js";

const newToken = () => `yr1_${randomBytes(32).toString("base64url")}`;
const newKey = () => digest(newToken());
const tick = () => new Promise<void>((resolve) => { setImmediate(resolve); });
function gate() {
  let open!: () => void;
  return { opened: new Promise<void>((resolve) => { open = resolve; }), open: () => open() };
}
const active = async () => ({ status: "active" as const });

// The class alone: one running place unless said otherwise. `hold` keeps that place until it is called.
function lineOf(numbers: Partial<typeof SIGN_IN_LINE> = {}, running = 1) {
  const line = new SignInLine(running, { ...SIGN_IN_LINE, waitMs: 600_000, ...numbers });
  const order: string[] = [], signal = new AbortController().signal;
  const ask = (name: string, key = name, leaving: AbortSignal = signal) =>
    line.run(key, leaving, undefined, async () => { order.push(name); return { status: "active" as const }; })
      .then(() => 200, (error: Error & { status?: number }) => error.status ?? error.message);
  const hold = () => {
    const go = gate();
    const held = line.run(newKey(), signal, undefined, async () => { await go.opened; return { status: "active" as const }; });
    return () => { go.open(); return held; };
  };
  return { line, order, ask, hold };
}
const refused = "timeout exceeded when trying to connect"; // the pool's own words, so reply and log are the pool's

describe("the sign-in line", () => {
  it("asks a key it has seen before the others, each side in the order of arrival", async () => {
    const { order, ask, hold } = lineOf();
    await ask("seen");
    const release = hold();
    const all = [ask("a"), ask("b"), ask("seen"), ask("c")];
    await release();
    await Promise.all(all);
    expect(order).toEqual(["seen", "seen", "a", "b", "c"]);
  });

  it("holds 200 at the back and refuses the next at once, while a seen key still gets a place", async () => {
    const { order, ask, hold } = lineOf();
    await ask("seen");
    const release = hold();
    const back = Array.from({ length: 200 }, (_, i) => ask(`u${i}`, newKey()));
    expect(await ask("201st", newKey())).toBe(refused);
    const front = ask("seen");
    await release();
    expect(await front).toBe(200);
    expect(new Set(await Promise.all(back))).toEqual(new Set([200]));
    expect(order).not.toContain("201st");
    expect(order[1]).toBe("seen");
  });

  it("sends a seen key to the back when the front is full", async () => {
    const { order, ask, hold } = lineOf({ front: 1 });
    await ask("a");
    await ask("b");
    const release = hold();
    const all = [ask("a"), ask("x", newKey()), ask("b")];
    await release();
    expect(await Promise.all(all)).toEqual([200, 200, 200]);
    expect(order).toEqual(["a", "b", "a", "x", "b"]);
  });

  it("gives one key 8 places in front and 8 at the back, and no 17th", async () => {
    const { order, ask, hold } = lineOf();
    await ask("seen");
    const release = hold();
    const early = ask("early", newKey());
    const mine = Array.from({ length: 16 }, (_, i) => ask(`m${i + 1}`, "seen"));
    expect(await ask("m17", "seen")).toBe(refused);
    const other = ask("other", newKey());
    await release();
    expect(await Promise.all([early, other, ...mine])).toEqual(Array(18).fill(200));
    expect(order.slice(1)).toEqual([...Array.from({ length: 8 }, (_, i) => `m${i + 1}`), "early",
      ...Array.from({ length: 8 }, (_, i) => `m${i + 9}`), "other"]);
  });

  it("gives a key it has not seen 8 places, all at the back", async () => {
    const { ask, hold } = lineOf();
    const release = hold();
    const mine = Array.from({ length: 8 }, (_, i) => ask(`m${i}`, "stranger"));
    expect(await ask("ninth", "stranger")).toBe(refused);
    const other = ask("other", newKey());
    await release();
    expect(await Promise.all([other, ...mine])).toEqual(Array(9).fill(200));
  });

  it("does not let one known key that keeps asking shut out a newcomer", async () => {
    const line = new SignInLine(2, { ...SIGN_IN_LINE, waitMs: 600_000 }), signal = new AbortController().signal;
    await line.run("known", signal, undefined, active);
    let stop = false, lookups = 0, newcomerAt: number | undefined;
    const slow = async () => { lookups++; await tick(); return { status: "active" as const }; };
    // Twelve requests of ONE person in the air, each sent again when it is answered or refused.
    const again = async () => { while (!stop) await line.run("known", signal, undefined, slow).then(() => undefined, tick); };
    const phones = Array.from({ length: 12 }, again);
    await tick();
    const from = lookups;
    const newcomer = line.run("newcomer", signal, undefined, async () => { newcomerAt = lookups - from; return active(); });
    while (newcomerAt === undefined && lookups - from < 2_000) await tick();
    stop = true;
    await Promise.all([newcomer, ...phones]);
    expect(newcomerAt).toBeLessThan(200);
  });

  it("gives the back the next place after its turns in front, and counts them again each time", async () => {
    const { order, ask, hold } = lineOf({ turns: 2 });
    const seen = ["f1", "f2", "f3", "f4", "f5"];
    for (const name of seen) await ask(name);
    order.length = 0;
    const release = hold();
    const all = [ask("b1"), ask("b2"), ...seen.map((name) => ask(name))];
    await release();
    await Promise.all(all);
    expect(order).toEqual(["f1", "f2", "b1", "f3", "f4", "b2", "f5"]);
  });

  it("starts the count of places in front again once nobody waits at the back", async () => {
    const { line, order, ask, hold } = lineOf({ turns: 2 });
    for (const name of ["f1", "f2", "f3"]) await ask(name);
    const release = hold(), go = gate(), phone = new AbortController(), signal = new AbortController().signal;
    const first = line.run("f1", signal, undefined, async () => { await go.opened; return active(); });
    const gone = ask("b1", "b1", phone.signal);
    await release(); // the first place in front, given while b1 waits
    phone.abort();
    order.length = 0;
    const all = [gone, ask("b2"), ask("f2"), ask("f3")];
    go.open();
    await Promise.all([first, ...all]);
    expect(order).toEqual(["f2", "f3", "b2"]);
  });

  it("refuses a waiter whose time is over when a place comes free, and gives the place to the next", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      const { order, ask, hold } = lineOf({ waitMs: 1_000 });
      let release = hold();
      const late = ask("late");
      clock.mockReturnValue(600);
      const fresh = ask("fresh");
      clock.mockReturnValue(1_100); // exactly the second of the first
      await release();
      expect([await late, await fresh, order]).toEqual([refused, 200, ["fresh"]]);
      release = hold();
      const last = ask("last");
      clock.mockReturnValue(3_000);
      await release();
      expect([await last, await ask("after")]).toEqual([refused, 200]); // the place was given back
    } finally {
      clock.mockRestore();
    }
  });

  it("gives the back its place after exactly 8 in a row to the front", async () => {
    const { order, ask, hold } = lineOf(); // the numbers of the server
    for (const key of ["a", "b"]) await ask(key);
    order.length = 0;
    const release = hold();
    const all = [...Array.from({ length: 8 }, () => ask("a")), ask("b"), ask("new")];
    await release();
    await Promise.all(all);
    expect(order.indexOf("new")).toBe(8);
  });

  it("ends a waiter at its request's own deadline, however late the clock is read again", async () => {
    const { line, order, ask, hold } = lineOf({ waitMs: 1_000 });
    for (const key of ["a", "b"]) await ask(key);
    order.length = 0;
    const release = hold(), signal = new AbortController().signal;
    const first = ["1", "2", "3", "4", "5", "6", "7"].map((name) => ask(name, "a"));
    const clock = vi.spyOn(performance, "now").mockReturnValueOnce(100).mockReturnValue(100.01);
    try {
      const late = line.run("a", signal, { expiresAt: 110 }, async () => { order.push("late"); return active(); })
        .catch((error: HttpError) => error.status);
      const rest = [ask("8", "b"), ask("9", "b"), ask("back")];
      clock.mockReturnValue(110.005);
      await release();
      await Promise.all([...first, ...rest]);
      // The count of 8 goes on over the overdue one: the back comes before the ninth.
      expect([await late, order]).toEqual([503, ["1", "2", "3", "4", "5", "6", "7", "8", "back", "9"]]);
    } finally {
      clock.mockRestore();
    }
  });

  it("refuses at the handover by the request's own deadline, with the word its timer would use", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      const { line, order, hold } = lineOf();
      const release = hold();
      const mine = line.run("own", new AbortController().signal, deadlineAfter(300),
        async () => { order.push("own"); return active(); }).catch((error: HttpError) => error.status);
      const next = line.run("next", new AbortController().signal, undefined, async () => { order.push("next"); return active(); });
      clock.mockReturnValue(400); // exactly its deadline
      await release();
      await next;
      expect([await mine, order, line.counts()]).toEqual([503, ["next"], [0, 0, 0]]);
    } finally {
      clock.mockRestore();
    }
  });

  it("does not count an overdue waiter in front as one of the turns", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      const { order, ask, hold } = lineOf({ turns: 2, waitMs: 1_000 });
      for (const key of ["f1", "f2", "f3"]) await ask(key);
      order.length = 0;
      const release = hold(), late = ask("f1");
      clock.mockReturnValue(600);
      const all = [late, ask("b"), ask("f2"), ask("f3")];
      clock.mockReturnValue(1_200);
      await release();
      await Promise.all(all);
      expect(order).toEqual(["f2", "f3", "b"]);
    } finally {
      clock.mockRestore();
    }
  });

  it("outdates every running lookup of a refused key", async () => {
    const { line, order, ask, hold } = lineOf({}, 3);
    const go = gate(), signal = new AbortController().signal;
    const older = [1, 2].map(() => line.run("k", signal, undefined, async () => { await go.opened; return active(); }));
    line.forget("k");
    go.open();
    await Promise.all(older);
    const releases = [hold(), hold(), hold()];
    const all = [ask("x"), ask("k")];
    for (const release of releases) await release();
    await Promise.all(all);
    expect(order).toEqual(["x", "k"]);
  });

  it("does not learn a key from an answer that was on its way when the key was refused", async () => {
    const { line, order, ask, hold } = lineOf({}, 3);
    const go = gate(), signal = new AbortController().signal;
    const slow = (key: string) => line.run(key, signal, undefined, async () => { await go.opened; return active(); });
    const older = [slow("k"), slow("o")];
    await line.run("k", signal, undefined, async () => { throw new HttpError(401, "unauthorized"); }).catch(() => undefined);
    go.open();
    await Promise.all(older);
    const releases = [hold(), hold(), hold()];
    const all = [ask("x"), ask("k"), ask("o")];
    for (const release of releases) await release();
    await Promise.all(all);
    expect(order).toEqual(["o", "x", "k"]);
  });

  it("does not learn a key from a 401 or a 503, and forgets it at a 401 or a 403", async () => {
    const { line, order, ask, hold } = lineOf();
    const signal = new AbortController().signal;
    const answering = (key: string, status: number) => line.run(key, signal, undefined,
      async () => { throw new HttpError(status, status === 503 ? "internal" : "unauthorized"); })
      .catch((error: { status: number }) => error.status);
    expect(await answering("never", 401)).toBe(401);
    expect(await answering("never", 503)).toBe(503);
    for (const key of ["kept", "lost401", "lost403"]) await ask(key);
    await answering("kept", 503);
    await answering("lost401", 401);
    await answering("lost403", 403);
    await line.run("closed", signal, undefined, active);
    await line.run("closed", signal, undefined, async () => ({ status: "closed" as const }));
    order.length = 0;
    const release = hold();
    const all = ["never", "lost401", "lost403", "closed", "kept"].map((name) => ask(name));
    await release();
    await Promise.all(all);
    expect(order).toEqual(["kept", "never", "lost401", "lost403", "closed"]);
  });

  it("forgets the least recently used key when it holds as many as it may", async () => {
    const { order, ask, hold } = lineOf({ known: 2 });
    for (const key of ["a", "b", "a", "c"]) await ask(key);
    order.length = 0;
    const release = hold();
    const all = [ask("b"), ask("a"), ask("c")];
    await release();
    await Promise.all(all);
    expect(order).toEqual(["a", "c", "b"]);
  });

  it("frees the place of one whose phone leaves, without asking the database", async () => {
    const { order, ask, hold } = lineOf({ back: 1 });
    const release = hold();
    const phone = new AbortController();
    const gone = ask("gone", newKey(), phone.signal);
    phone.abort();
    expect(await gone).toBe(503);
    const next = ask("next", newKey());
    await release();
    expect(await next).toBe(200);
    expect(order).toEqual(["next"]);
  });

  it("lets nobody wait longer than a second, or than its own deadline", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { line, order, hold } = lineOf({ waitMs: SIGN_IN_LINE.waitMs });
      const release = hold();
      const signal = new AbortController().signal, seen: Array<[number, string]> = [];
      const wait = (name: string, deadlineMs?: number) => line.run(newKey(), signal,
        deadlineMs === undefined ? undefined : deadlineAfter(deadlineMs), active)
        .catch((error: Error) => { seen.push([performance.now(), `${name} ${error.message}`]); });
      await vi.advanceTimersByTimeAsync(60_000); // a server that has been up for a while (F-T-056-820)
      const start = performance.now();
      const all = [wait("plain"), wait("short", 300), wait("long", 5_000)];
      await vi.advanceTimersByTimeAsync(999);
      expect(seen.map(([at, what]) => [at - start, what])).toEqual([[300, "short internal"]]);
      await vi.advanceTimersByTimeAsync(1);
      await Promise.all(all);
      expect(seen.slice(1).map(([at, what]) => [at - start, what]))
        .toEqual([[1_000, `plain ${refused}`], [1_000, `long ${refused}`]]);
      expect(vi.getTimerCount()).toBe(0);
      await release();
      expect(order).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the place of a lookup whose phone has left until the lookup settles, and gives it back once", async () => {
    const { line, order, ask } = lineOf();
    const phone = new AbortController(), go = gate();
    const running = line.run(newKey(), phone.signal, undefined, async () => { await go.opened; throw new Error("broken"); })
      .catch((error: Error) => error.message);
    phone.abort();
    const next = ask("next", newKey());
    await tick();
    expect(order).toEqual([]);
    go.open();
    expect(await running).toBe("broken");
    expect(await next).toBe(200);
    // Given back once: with one place, a second lookup waits for the first again.
    const second = gate();
    const held = line.run(newKey(), new AbortController().signal, undefined,
      async () => { await second.opened; return { status: "active" as const }; });
    const last = ask("last", newKey());
    await tick();
    expect(order).toEqual(["next"]);
    second.open();
    await Promise.all([held, last]);
  });

  it("leaves nothing behind after grants, phones that left and waits that ran out", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { line, ask, hold } = lineOf({ waitMs: 1_000 }, 2);
      const phone = new AbortController(), stays = new AbortController();
      const first = hold(), second = hold();
      const late = ask("late", "late", stays.signal);
      await vi.advanceTimersByTimeAsync(1_000);
      const gone = ask("gone", "gone", phone.signal), next = ask("next", "next", stays.signal);
      phone.abort();
      await first();
      expect([await late, await gone, await next]).toEqual([refused, 503, 200]);
      // A place given back while nobody waits leaves the other one taken.
      const third = hold(), last = ask("last", "last", stays.signal);
      expect(line.counts()).toEqual([2, 0, 1]);
      await second();
      await third();
      expect([await last, line.counts(), vi.getTimerCount()]).toEqual([200, [0, 0, 0], 0]);
      for (const { signal } of [phone, stays]) expect(getEventListeners(signal, "abort")).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows no key and no hash of one to whoever looks at it", async () => {
    const { line, ask, hold } = lineOf();
    const hash = newKey();
    await ask("seen", hash);
    const release = hold();
    const waiting = ask("waiting", hash);
    expect(`${JSON.stringify(line)} ${inspect(line, { showHidden: true, depth: 10 })}`).not.toContain(hash);
    await release();
    await waiting;
  });
});

describe.skipIf(skipDbTests)("the sign-in line in the server", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const waitMs = SIGN_IN_LINE.waitMs;
  const cleanups: Array<() => Promise<unknown>> = [];
  beforeAll(async () => {
    SIGN_IN_LINE.waitMs = 600_000; // nothing here may run out of time
    suite = await isolatedDatabase();
  }, 40_000);
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });
  afterAll(async () => { SIGN_IN_LINE.waitMs = waitMs; await suite?.close(); });

  async function person() {
    const id = newOpaqueId("acct"), token = newToken();
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      VALUES ($1, $1, '2026-12-16', true)`, [id]);
    await suite.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [digest(token), id]);
    return { id, token };
  }

  let lapse: () => Promise<unknown> = async () => undefined;

  // A sign-in pool of one connection: one lookup runs, the others stand in the line.
  async function server(max = 1) {
    const preAuth = createAppPool(suite.config.DATABASE_URL, max);
    preAuth.options.connectionTimeoutMillis = 30_000;
    cleanups.push(() => preAuth.end());
    const lines: string[] = [], selects: string[] = [];
    const app = buildApp({ config: { ...suite.config, CONSENT_V3_ENABLED: true }, redisPrefix: suite.redisPrefix, media: idleMedia,
      log: (line) => { lines.push(line); },
      pools: { foreground: suite.pool, maintenance: suite.pool, delivery: suite.pool, preAuth } });
    app.get("/test/me", async (request) => ({ id: await viewer(suite.pool, request) }));
    // A 401 after the sign-in, which makes the reply take its second look at the session.
    app.get("/test/lapsed", async (request) => {
      await viewer(suite.pool, request);
      await lapse();
      throw new HttpError(401, "unauthorized");
    });
    cleanups.push(() => app.close());
    await app.ready();
    preAuth.on("connect", (client: PoolClient) => {
      const query = client.query.bind(client) as (...args: unknown[]) => unknown;
      client.query = ((...args: unknown[]) => {
        if (String(args[0]).includes("FROM sessions")) selects.push((args[1] as string[])[0]!);
        return query(...args);
      }) as never;
    });
    const entered = vi.spyOn(SignInLine.prototype, "run");
    const ask = (token: string, url = "/test/me", method: "GET" | "DELETE" = "GET") =>
      app.inject({ method, url, headers: { authorization: `Bearer ${token}` } }).then((reply) => reply);
    const stand = async (count: number) => { while (entered.mock.calls.length < count) await tick(); };
    const hold = async () => {
      const held = await preAuth.connect();
      let free = false;
      const release = () => { if (!free) held.release(); free = true; };
      cleanups.push(async () => release());
      return release;
    };
    return { app, preAuth, lines, selects, ask, stand, hold, entered };
  }

  it("answers a person the server has seen before the strangers who came first", async () => {
    const s = await server(), p = await person();
    expect((await s.ask(p.token)).statusCode).toBe(200);
    s.selects.length = 0;
    const release = await s.hold();
    const strangers = Array.from({ length: 50 }, () => s.ask(newToken()));
    await s.stand(51);
    const mine = s.ask(p.token);
    await s.stand(52);
    release();
    expect((await mine).statusCode).toBe(200);
    await Promise.all(strangers);
    // One stranger's lookup already ran; the person's is the next.
    expect(s.selects.indexOf(digest(p.token))).toBe(1);
  });

  it("refuses the 201st stranger at once, with no database work, and the pool's own log word", async () => {
    const s = await server(), p = await person();
    await s.ask(p.token);
    s.selects.length = 0;
    const release = await s.hold();
    const strangers = Array.from({ length: 201 }, () => s.ask(newToken()));
    await s.stand(202);
    const connect = vi.spyOn(s.preAuth, "connect");
    const over = await s.ask(newToken());
    expect([over.statusCode, over.json()]).toEqual([503, { error: "internal" }]);
    expect(connect).not.toHaveBeenCalled();
    expect(s.selects).toEqual([]);
    expect(s.lines.join("")).toContain("database_pool_full");
    const mine = s.ask(p.token);
    await s.stand(204);
    release();
    expect((await mine).statusCode).toBe(200);
    await Promise.all(strangers);
  });

  it("forgets a key at once when its person signs out or is suspended, also on the routes still open to them", async () => {
    const s = await server();
    const cases: Array<[string, (p: { id: string; token: string }) => Promise<number[]>]> = [
      ["signed out", async (p) => [(await s.ask(p.token, "/v1/session", "DELETE")).statusCode, (await s.ask(p.token)).statusCode]],
      ["suspended", async (p) => { await suspend(p.id); return [(await s.ask(p.token)).statusCode]; }],
      ["status of a suspended", async (p) => { await suspend(p.id); return [(await s.ask(p.token, "/v1/account/status")).statusCode]; }],
    ];
    const expected = [[204, 401], [403], [200]];
    for (const [index, [name, lose]] of cases.entries()) {
      const p = await person(), keeper = await person();
      await s.ask(p.token);
      await s.ask(keeper.token);
      expect(await lose(p), name).toEqual(expected[index]);
      s.selects.length = 0;
      const release = await s.hold();
      s.entered.mockClear();
      const first = s.ask(newToken()), stranger = s.ask(newToken());
      await s.stand(2);
      const lost = s.ask(p.token), kept = s.ask(keeper.token);
      await s.stand(4);
      release();
      await Promise.all([first, stranger, lost, kept]);
      expect(s.selects.slice(1).indexOf(digest(keeper.token)), name).toBe(0);
      expect(s.selects.at(-1), name).toBe(digest(p.token));
    }
  });
  const suspend = (id: string) => suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [id]);

  it("forgets a key that the second look refuses, and keeps it when the second look says 503", async () => {
    const s = await server();
    const signOut = (id: string) => suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [id]);
    const set = (change: string) => (id: string) => suite.pool.query(`UPDATE accounts SET ${change} WHERE id = $1`, [id]);
    const close = set("status = 'closed', closed_at = clock_timestamp(), line_id = gen_random_uuid(), install_hash = NULL");
    const unreadable = async () => {
      vi.spyOn(suite.pool, "connect").mockImplementationOnce((() => Promise.reject(new Error("broken"))) as never);
    };
    const cases = [[503, async () => undefined, 1], [403, suspend, 2], [401, signOut, 2], [401, close, 2],
      [403, set("status = 'banned'"), 2], [503, unreadable, 1],
      // 409 `suspended` is about the other person: who asks stays in front (F-T-056-850).
      [409, async () => { throw new HttpError(409, "suspended"); }, 1]] as const;
    for (const [status, act, place] of cases) {
      const p = await person();
      lapse = () => act(p.id);
      expect((await s.ask(p.token, "/test/lapsed")).statusCode).toBe(status);
      const release = await s.hold();
      s.selects.length = 0;
      s.entered.mockClear();
      const all = [s.ask(newToken()), s.ask(newToken()), s.ask(p.token)]; // one runs, a stranger waits, then the person
      await s.stand(3);
      release();
      await Promise.all(all);
      expect(s.selects.indexOf(digest(p.token)), `${status}`).toBe(place);
    }
  });

  it("gives the line the deadline of the request", async () => {
    const s = await server();
    const release = await s.hold();
    const first = s.ask(newToken());
    await s.stand(1);
    const short = await s.ask(newToken(), `/v3/friendships/${newOpaqueId("fshp")}/call-consent`); // still held
    expect(short.statusCode).toBe(503);
    expect((s.entered.mock.contexts[0] as SignInLine).counts()).toEqual([1, 0, 0]);
    release();
    await first;
  });

  it("asks the database for a seen key every time", async () => {
    const s = await server(), p = await person();
    await s.ask(p.token);
    await suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [p.id]);
    expect((await s.ask(p.token)).statusCode).toBe(401);
    expect(s.selects).toEqual([digest(p.token), digest(p.token)]);
  });

  it("leaves the listener its connection: one lookup fewer than the pool can hold", async () => {
    const s = await server(2);
    const go = gate();
    cleanups.push(async () => go.open());
    s.preAuth.on("connect", (client: PoolClient) => {
      const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
      client.query = (async (...args: unknown[]) => {
        if (String(args[0]).includes("FROM sessions")) await go.opened;
        return query(...args);
      }) as never;
    });
    const strangers = Array.from({ length: 5 }, () => s.ask(newToken()));
    await s.stand(5);
    const revocations = new Revocations(s.preAuth);
    cleanups.push(() => revocations.close());
    s.preAuth.options.connectionTimeoutMillis = 2_000;
    await expect(revocations.listen()).resolves.toBeUndefined();
    go.open();
    await Promise.all(strangers);
  });

  it("is empty again after a storm, and says nothing of a key", async () => {
    const s = await server(), p = await person();
    await s.ask(p.token);
    await s.app.listen({ host: "127.0.0.1", port: 0 });
    const port = (s.app.server.address() as { port: number }).port;
    const release = await s.hold();
    s.entered.mockClear();
    const tokens = [p.token, ...Array.from({ length: 5 }, newToken)];
    const replies = [...tokens.map((token) => s.ask(token)), ...Array.from({ length: 12 }, () => s.ask(p.token))];
    const phones = Array.from({ length: 10 }, () => {
      const socket = connect(port, "127.0.0.1");
      socket.on("error", () => undefined);
      socket.write(`GET /test/me HTTP/1.1\r\nhost: 127.0.0.1\r\nauthorization: Bearer ${newToken()}\r\n\r\n`);
      return socket;
    });
    await s.stand(28);
    SIGN_IN_LINE.waitMs = 1; // three more, whose time runs out while the place is held
    const late = Array.from({ length: 3 }, () => s.ask(newToken()));
    await s.stand(31);
    SIGN_IN_LINE.waitMs = 600_000;
    expect((await Promise.all(late)).map((reply) => reply.statusCode)).toEqual([503, 503, 503]);
    const line = s.entered.mock.contexts[0] as SignInLine;
    phones.forEach((socket) => socket.destroy());
    await vi.waitFor(() => expect(line.counts()).toEqual([1, 8, 9])); // the phones gave up their places
    release();
    const bodies = (await Promise.all(replies)).map((reply) => reply.body);
    // All places are free: a stranger is asked and answered as on a quiet server.
    expect((await s.ask(newToken())).statusCode).toBe(401);
    expect((await s.ask(p.token)).statusCode).toBe(200);
    expect(line.counts()).toEqual([0, 0, 0]);
    const said = [...s.lines, ...bodies].join("");
    for (const token of tokens) {
      expect(said).not.toContain(token);
      expect(said).not.toContain(digest(token));
    }
  });
});
