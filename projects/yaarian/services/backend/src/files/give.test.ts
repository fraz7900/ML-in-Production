// T-056 A7: the one route that gives a file out. Its kind `trial` exists only in this file's own schema.
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { request, type IncomingHttpHeaders } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { Redis } from "ioredis";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Admission } from "../admission.js";
import { buildApp, createAppPool } from "../app.js";
import { RateLimiter } from "../limits.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import type { ServedKind } from "./kinds.js";

const LARGEST = 409_600;
// A rule that needs a join, as the real ones will.
const trial: ServedKind = {
  name: "trial", type: "image/jpeg", maxBytes: LARGEST, perDay: 10, lastTenth: false,
  parties: async () => [], rule: async () => {}, use: async () => {},
  read: (viewer, file) =>
    `EXISTS (SELECT 1 FROM may m JOIN accounts a ON a.id = m.viewer WHERE m.file_id = ${file}.id AND m.viewer = ${viewer})`,
};
const gate = () => {
  let open!: () => void;
  return { opened: new Promise<void>((resolve) => { open = resolve; }), open: () => open() };
};
const NOT_FOUND = '{"error":"not_found"}';

describe.skipIf(skipDbTests)("T-056 A7: giving a file out (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let files: Pool, redis: Redis, port: number;
  const logs: string[] = [];
  const db = (sql: string, values: unknown[] = []) => suite.pool.query(sql, values);

  const build = (fileKinds: ServedKind[], own: { foreground?: Pool; preAuth?: Pool } = {}) => buildApp({
    config: suite.config, redisPrefix: suite.redisPrefix, fileKinds,
    pools: { foreground: suite.pool, maintenance: suite.pool, delivery: suite.pool, preAuth: suite.pool, files, ...own },
    log: (line) => logs.push(line) });

  beforeAll(async () => {
    suite = await isolatedDatabase();
    await db(`CREATE TABLE may (file_id text, viewer text);
      ALTER TABLE files DROP CONSTRAINT files_kind, ADD CONSTRAINT files_kind CHECK (kind IN ('trial', 'other'))`);
    files = createAppPool(suite.config.DATABASE_URL, 3);
    redis = new Redis(suite.config.REDIS_URL);
    app = build([trial]);
    await app.listen({ host: "127.0.0.1", port: 0 });
    port = (app.server.address() as AddressInfo).port;
  }, 40_000);
  afterAll(async () => {
    app?.server.closeAllConnections();
    await app?.close();
    redis?.disconnect();
    await files?.end();
    await suite?.close();
  }, 20_000);
  // What a test that fails may leave behind: callers who have not left, and statements that are held.
  const callers: { sent: ReturnType<typeof request>; answer: Promise<unknown> }[] = [];
  const holds: (() => Promise<unknown>)[] = [];
  afterEach(async () => {
    const left = callers.splice(0);
    for (const { sent } of left) sent.destroy();
    await Promise.allSettled([...left.map((caller) => caller.answer), ...holds.splice(0).map((letGo) => letGo())]);
    vi.restoreAllMocks();
  });

  async function person(status = "active") {
    const id = newOpaqueId("acct"), token = `yr1_${randomBytes(32).toString("base64url")}`;
    await db(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, '2026-12-16', true)`, [id]);
    await db("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')",
      [createHash("sha256").update(token).digest("hex"), id]);
    if (status === "closed") {
      await db("UPDATE accounts SET status = 'closed', closed_at = now(), line_id = gen_random_uuid(), install_hash = NULL WHERE id = $1", [id]);
    } else await db("UPDATE accounts SET status = $2 WHERE id = $1", [id, status]);
    return { id, token };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  async function file(owner: Person, readers: Person[] = [owner], bytes = Buffer.from("PRIVATE-BYTES"), kind = "trial") {
    const id = newOpaqueId("fil");
    await db(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $4))
      INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $2, $3, $1, 'd', octet_length($4))`,
    [id, owner.id, kind, bytes]);
    for (const reader of readers) await db("INSERT INTO may VALUES ($1, $2)", [id, reader.id]);
    return id;
  }
  const befriend = (a: Person, b: Person) => db(`INSERT INTO friendships (id, account_a, account_b, since)
    VALUES ($1, $2, $3, now())`, [newOpaqueId("fshp"), ...[a.id, b.id].sort()]);

  interface Answer { status: number; headers: IncomingHttpHeaders; body: Buffer }
  function open(who: Person | undefined, id: string) {
    let sent!: ReturnType<typeof request>;
    const answer = new Promise<Answer>((resolve, reject) => {
      sent = request({ host: "127.0.0.1", port, path: `/v1/files/${id}`, agent: false,
        // A type that the phone names is not the type it gets.
        headers: { accept: "text/html", "content-type": "text/html",
          ...who && { authorization: `Bearer ${who.token}` } } }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(chunk)).on("error", reject).on("end", () =>
          resolve({ status: response.statusCode!, headers: response.headers, body: Buffer.concat(chunks) }));
      });
      sent.on("error", reject).end();
    });
    answer.catch(() => {});
    callers.push({ sent, answer });
    return { sent, answer };
  }
  const ask = (who: Person | undefined, id: string) => open(who, id).answer;
  const status = async (who: Person, id: string) => (await ask(who, id)).status;
  // What a refusal shows. Only the time and the connection's own headers may differ.
  const shown = ({ status, headers, body }: Answer) => ({ status, body: body.toString(),
    headers: Object.entries(headers).filter(([name]) => !["date", "connection", "keep-alive"].includes(name)) });
  // Stops every statement of the route, before or after the database has run it. `one` lets the oldest go.
  function hold(when: "before" | "after" = "after") {
    const real = files.query.bind(files) as (...args: unknown[]) => Promise<unknown>;
    const go = gate(), each: (() => void)[] = [];
    const held = { asked: 0, go: go.open, one: () => each.shift()!() };
    const runs: Promise<unknown>[] = [];
    const statement = async (...args: unknown[]) => {
      const result = when === "after" ? await real(...args) : undefined;
      const own = gate();
      each.push(own.open);
      ++held.asked;
      await Promise.race([go.opened, own.opened]);
      return when === "after" ? result : real(...args);
    };
    vi.spyOn(files, "query").mockImplementation(((...args: unknown[]) => {
      const run = statement(...args);
      runs.push(run);
      return run;
    }) as never);
    holds.push(() => { go.open(); return Promise.allSettled(runs); });
    return held;
  }
  // The questions at the server's queue: whether each still waits, and whether its asker's own place is back.
  function queue(who: Person) {
    const real = Admission.prototype.acquire;
    const waiting: { waits: boolean; own: { back: boolean } }[] = [];
    let own = { back: false };
    vi.spyOn(Admission.prototype, "acquire").mockImplementation(function (this: Admission, account, signal, deadline) {
      const place = real.call(this, account, signal, deadline);
      if (account === who.id) {
        // The sign-in takes one of its own first; the last one before the server's is the person's for a file.
        const seen: { back: boolean } = { back: false };
        own = seen;
        return place.then((release) => () => { seen.back = true; release(); });
      }
      if (account === "server") {
        const entry = { waits: true, own };
        waiting.push(entry);
        const ended = () => { entry.waits = false; };
        void place.then(ended, ended);
      }
      return place;
    });
    return waiting;
  }
  const pause = () => new Promise((resolve) => setTimeout(resolve, 300));
  const questions = (asks: [Person, string][]) =>
    asks.map(([who, path]) => `GET /v1/${path} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${who.token}\r\n\r\n`).join("");
  // A connection that asks and reads nothing.
  function deaf(...asks: [Person, string][]) {
    const socket = connect(port, "127.0.0.1").on("error", () => {});
    socket.pause();
    socket.write(questions(asks));
    return socket;
  }
  // The answer of `discovery` never comes, so nothing behind it on its connection can go out.
  function stuckDiscovery(seen: (limit: string) => void = () => {}) {
    const stuck = gate(), check = RateLimiter.prototype.check;
    vi.spyOn(RateLimiter.prototype, "check").mockImplementation(async function (this: RateLimiter, name, subject) {
      seen(name);
      if (name === "discovery") await stuck.opened;
      return check.call(this, name, subject);
    });
    return stuck;
  }
  // The server's end of the next connection.
  const nextConnection = async () => (await once(app.server, "connection"))[0] as Socket;
  // Eight people hold two places each, so the server's 16 are taken and their statements held. A ninth has a file.
  async function fullServer() {
    const people = await Promise.all(Array.from({ length: 9 }, () => person()));
    const ids = await Promise.all(people.map((who) => file(who)));
    const held = hold();
    const sixteen = people.slice(0, 8).flatMap((who, i) => [ask(who, ids[i]!), ask(who, ids[i]!)]);
    await expect.poll(() => held.asked, { timeout: 5_000 }).toBe(16);
    return { held, sixteen, ninth: people[8]!, id: ids[8]! };
  }
  // Both of a person's places are free: two new questions reach the database together.
  async function bothPlacesFree(who: Person, id: string) {
    const held = hold(), two = [ask(who, id), ask(who, id)];
    await expect.poll(() => held.asked, { timeout: 1_500 }).toBe(2);
    held.go();
    expect((await Promise.all(two)).map((answer) => answer.status)).toEqual([200, 200]);
    vi.mocked(files.query).mockRestore();
  }

  it("gives the file to the owner, a friend and a stranger whom the rule lets through, with fixed headers", async () => {
    const [me, friend, stranger, other] = [await person(), await person(), await person(), await person()];
    await befriend(me, friend);
    await befriend(me, other);
    const id = await file(me, [me, friend, stranger]);
    for (const who of [me, friend, stranger]) {
      const { status, headers, body } = await ask(who, id);
      expect([status, body.toString()]).toEqual([200, "PRIVATE-BYTES"]);
      expect(headers).toMatchObject({ "content-type": "image/jpeg", "content-length": "13",
        "x-content-type-options": "nosniff", "cache-control": "private, no-store",
        "content-security-policy": "sandbox; default-src 'none'", "cross-origin-resource-policy": "same-origin",
        "content-disposition": "attachment" });
      // Nothing else goes with a file.
      expect(shown({ status, headers, body }).headers.map(([name]) => name).sort()).toEqual(["cache-control",
        "content-disposition", "content-length", "content-security-policy", "content-type",
        "cross-origin-resource-policy", "vary", "x-content-type-options"]);
    }
    // Refused by the rule, also as the owner and as a friend.
    const theirs = await file(me, []);
    for (const who of [me, friend, other]) expect(shown(await ask(who, theirs))).toMatchObject({ status: 404 });
  });

  it("answers every refusal of a file with the same bytes and headers", async () => {
    const [me, viewer] = [await person(), await person()];
    const marked = async (column: string) => {
      const id = await file(me, [viewer]);
      await db(`UPDATE files SET ${column} = now() WHERE id = $1`, [id]);
      return id;
    };
    const erased = await file(me, [viewer]);
    await db("DELETE FROM files WHERE id = $1", [erased]);
    const refused = [newOpaqueId("fil"), erased, "x", newOpaqueId("acct"), await file(me, []),
      await file(me, [viewer], Buffer.from("x"), "other"), await marked("removed_at"), await marked("replaced_at"),
      await marked("taken_down_at")];
    const first = shown(await ask(viewer, refused[0]!));
    expect(first).toMatchObject({ status: 404, body: NOT_FOUND });
    for (const id of refused) expect(shown(await ask(viewer, id)), id).toEqual(first);
  });

  it("answers an id of any length or form as a missing file, and counts it", async () => {
    const me = await person();
    const key = `${suite.redisPrefix}:limit:fileQuestions:${createHash("sha256").update(me.id).digest("hex")}`;
    const missing = shown(await ask(me, newOpaqueId("fil")));
    const wrong = ["x".repeat(100), "x".repeat(101), "x".repeat(300), `${newOpaqueId("fil")}/x`, "",
      `${await file(me)}/x`]; // behind the id of a file that this person may see
    for (const [i, id] of wrong.entries()) {
      expect(shown(await ask(me, id)), id).toEqual(missing);
      expect(await redis.get(key), id).toBe(String(i + 2));
      expect((await ask(undefined, id)).status, id).toBe(401);
    }
    await redis.set(key, 1_000);
    for (const id of wrong) expect(await status(me, id), id).toBe(429);
  });

  it("refuses a sign-in as every route does", async () => {
    const me = await person(), id = await file(me);
    expect(await status((await person("suspended")), id)).toBe(403);
    expect(await status((await person("closed")), id)).toBe(401);
    expect((await ask(undefined, id)).status).toBe(401);
  });

  it("lets nothing through that a mark or the rule refuses between the question and the statement", async () => {
    const [me, viewer] = [await person(), await person()];
    for (const change of ["UPDATE files SET taken_down_at = now() WHERE id = $1", "DELETE FROM may WHERE file_id = $1",
      "UPDATE accounts SET status = 'suspended' WHERE id = (SELECT viewer FROM may WHERE file_id = $1)"]) {
      const id = await file(me, [viewer]), held = hold("before"), answer = ask(viewer, id);
      await expect.poll(() => held.asked).toBe(1);
      await db(change, [id]);
      held.go();
      expect((await answer).status).toBe(404);
      vi.mocked(files.query).mockRestore();
    }
  });

  it("counts every question first, then by who asks, and a refused one only in the first count", async () => {
    const key = (name: string, who: Person) =>
      `${suite.redisPrefix}:limit:${name}:${createHash("sha256").update(who.id).digest("hex")}`;
    const [me, friend, stranger] = [await person(), await person(), await person()];
    await befriend(me, friend);
    const id = await file(me, [me, friend, stranger]);
    const counts = (who: Person) => Promise.all(["fileQuestions", "filesStranger", "filesFriend"]
      .map((name) => redis.get(key(name, who))));
    // A counter of downloads lasts an hour from its first one.
    const [owner, reader] = [await person(), await person()], seen = await file(owner, [owner, reader]);
    for (const [name, who] of [["filesFriend", owner], ["filesStranger", reader]] as const) {
      expect(await status(who, seen)).toBe(200);
      const ttl = await redis.ttl(key(name, who));
      expect(ttl > 3_500 && ttl <= 3_600, name).toBe(true);
    }
    expect(await status(stranger, newOpaqueId("fil"))).toBe(404);
    expect(await status(stranger, "x")).toBe(404);
    expect(await counts(stranger)).toEqual(["2", null, null]);
    // 100 for a stranger, 600 for one's own files and a friend's together.
    await redis.set(key("filesStranger", stranger), 99);
    expect([await status(stranger, id), await status(stranger, id)]).toEqual([200, 429]);
    expect(await counts(stranger)).toEqual(["4", "101", null]);
    for (const who of [me, friend]) {
      await redis.set(key("filesStranger", who), 100);
      await redis.set(key("filesFriend", who), 599);
      expect([await status(who, id), await status(who, id)]).toEqual([200, 429]);
    }
    expect(await redis.ttl(key("fileQuestions", me))).toBeGreaterThan(3_500);
    // 1,000 of any outcome; after that the answer is the same for a file and for none.
    await redis.set(key("fileQuestions", stranger), 999);
    expect(await status(stranger, newOpaqueId("fil"))).toBe(404);
    const statements = vi.spyOn(files, "query");
    const [one, none] = [await ask(stranger, id), await ask(stranger, newOpaqueId("fil"))];
    expect(one.status).toBe(429);
    expect(shown(none)).toEqual(shown(one));
    expect(statements).not.toHaveBeenCalled();
  });

  it("holds a place while the statement runs, also when the phone has gone, and frees only its own", async () => {
    const me = await person(), id = await file(me);
    const held = hold();
    const first = open(me, id), second = open(me, id);
    await expect.poll(() => held.asked).toBe(2);
    // One that leaves while it waits frees nothing.
    const waiting = open(me, id);
    await pause();
    waiting.sent.destroy();
    first.sent.destroy();
    await pause();
    const next = ask(me, id);
    await pause();
    expect(held.asked).toBe(2);
    second.sent.destroy();
    held.go();
    expect((await next).status).toBe(200);
    vi.mocked(files.query).mockRestore();
    await bothPlacesFree(me, id);
  });

  it("gives the connection of the database back before the first byte goes out", async () => {
    const [me, other] = [await person(), await person()], id = await file(me, [me], randomBytes(LARGEST));
    const busy: number[] = [];
    app.server.once("request", (_request, response) => {
      const head = response.writeHead.bind(response) as (...args: unknown[]) => typeof response;
      response.writeHead = ((...args: unknown[]) => {
        busy.push(files.totalCount - files.idleCount);
        return head(...args);
      }) as never;
    });
    expect(await status(me, id)).toBe(200);
    expect(busy).toEqual([0]);
    // Several on one connection, none able to go out: both are answered, and no connection is taken.
    const stuck = stuckDiscovery(), timers = vi.spyOn(globalThis, "setTimeout");
    const socket = deaf([other, "discovery"], [me, `files/${id}`], [me, `files/${id}`]);
    try {
      await expect.poll(() => timers.mock.calls.filter((call) => call[1] === 3_000 + LARGEST / 20).length).toBe(2);
      expect([files.totalCount > 0, files.totalCount - files.idleCount, files.waitingCount]).toEqual([true, 0, 0]);
    } finally {
      socket.destroy();
      stuck.open();
    }
    await bothPlacesFree(me, id);
  });

  it("ends an answer without a file too, also one that waits behind another route's", async () => {
    const [me, other] = [await person(), await person()], id = await file(me);
    const stuck = stuckDiscovery();
    const statements = vi.spyOn(files, "query"), missing = `files/${newOpaqueId("fil")}`;
    const socket = deaf([other, "discovery"], [me, missing], [me, missing]);
    try {
      await expect.poll(() => statements.mock.calls.length).toBe(2);
      expect(await status(me, id)).toBe(503); // the two 404s hold both places
      socket.resume();
      await expect.poll(() => socket.destroyed, { timeout: 3_000 }).toBe(true);
      statements.mockRestore();
      await bothPlacesFree(me, id);
    } finally {
      socket.destroy();
      stuck.open();
    }
  });

  it("reads no byte of a refused file", async () => {
    const [me, viewer] = [await person(), await person()];
    const bytes = randomBytes(LARGEST);
    const allowed = await file(me, [viewer], bytes), refused = await file(me, [], bytes);
    const unknown = await file(me, [viewer], bytes, "other");
    const sent = vi.spyOn(files, "query");
    expect(await status(viewer, allowed)).toBe(200);
    expect(sent).toHaveBeenCalledTimes(1); // one statement decides and reads
    const statement = (sent.mock.calls[0] as unknown[])[0] as string;
    expect(statement).toContain("ELSE false");
    // The blocks of the large values that this transaction alone has asked for.
    const touched = async (id: string) => {
      const client = await suite.pool.connect();
      try {
        await client.query("BEGIN");
        const fetched = async () => Number((await client.query<{ n: string }>(`SELECT pg_stat_get_xact_blocks_fetched(
          reltoastrelid) AS n FROM pg_class WHERE oid = 'file_bytes'::regclass`)).rows[0]!.n);
        const before = await fetched();
        await client.query(statement, [viewer.id, id]);
        return await fetched() - before;
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    };
    expect(await touched(allowed)).toBeGreaterThan(10);
    expect([await touched(refused), await touched(unknown)]).toEqual([0, 0]);
  });

  it("says nothing of the database's error", async () => {
    const me = await person(), id = await file(me);
    vi.spyOn(files, "query").mockRejectedValue(new Error(`PRIVATE ${id} ${me.id}`) as never);
    logs.length = 0;
    expect(shown(await ask(me, id))).toMatchObject({ status: 503, body: '{"error":"internal"}' });
    await expect.poll(() => logs.join("")).toContain("/v1/files/*");
    expect(logs.join("")).not.toMatch(new RegExp(`PRIVATE|${id}|${me.id}`));
  });

  it("does not start with a wrong name or type of a kind, without a rule, or with a name twice", () => {
    for (const wrong of [{ name: "a' THEN true --" }, { type: undefined }, { type: "text html" },
      { read: undefined }, { read: () => "" }]) {
      expect(() => build([{ ...trial, ...wrong } as ServedKind])).toThrow("a kind of file is wrong");
    }
    expect(() => build([trial, trial])).toThrow("a kind of file is wrong");
  });

  it("lets a person's third question wait and go; one that leaves while it waits frees and leaves nothing", async () => {
    const me = await person(), id = await file(me);
    const held = hold(), two = [ask(me, id), ask(me, id)];
    await expect.poll(() => held.asked).toBe(2);
    const third = ask(me, id), leaver = open(me, id);
    await pause();
    leaver.sent.destroy();
    await pause();
    expect(held.asked).toBe(2);
    held.one();
    await expect.poll(() => held.asked, { timeout: 1_000 }).toBe(3);
    // One place became free, and the third has it.
    const fourth = ask(me, id);
    await pause();
    expect(held.asked).toBe(3);
    held.go();
    expect((await Promise.all([...two, third, fourth])).map((answer) => answer.status)).toEqual([200, 200, 200, 200]);
    expect(held.asked).toBe(4); // the one that left never reached the database
  });

  it("tells a person's third question 503 after 2 s", async () => {
    const me = await person(), id = await file(me);
    const held = hold(), two = [ask(me, id), ask(me, id)];
    await expect.poll(() => held.asked).toBe(2);
    const began = Date.now();
    expect(await status(me, id)).toBe(503);
    expect(Date.now() - began).toBeGreaterThan(1_900);
    expect(held.asked).toBe(2);
    held.go();
    await Promise.all(two);
  });

  it("has 16 places on the server: the 17th waits, and none is left taken", async () => {
    for (const round of [1, 2]) {
      const { held, sixteen, ninth, id } = await fullServer();
      const next = ask(ninth, id);
      await pause();
      expect(held.asked, `round ${round}`).toBe(16);
      held.go();
      expect([...await Promise.all(sixteen), await next].map((answer) => answer.status)).toEqual(Array(17).fill(200));
      vi.mocked(files.query).mockRestore();
    }
  });

  it("gives a person's own place back at once when, the server being full, their wait ends or they leave", async () => {
    const { held, sixteen, ninth, id } = await fullServer();
    const waiting = queue(ninth);
    // Both ends are seen while the 16 are still held.
    expect(await status(ninth, id)).toBe(503);
    expect(waiting).toEqual([{ waits: false, own: { back: true } }]);
    const leaver = open(ninth, id);
    await expect.poll(() => waiting.length).toBe(2);
    expect(waiting[1]).toEqual({ waits: true, own: { back: false } });
    leaver.sent.destroy();
    await expect.poll(() => waiting[1], { timeout: 500 }).toEqual({ waits: false, own: { back: true } });
    held.go();
    await Promise.all(sixteen);
    await pause();
    expect(held.asked).toBe(16); // neither of the two reached the database
    vi.mocked(files.query).mockRestore();
    await bothPlacesFree(ninth, id);
  });

  it("signs a person in on none of chat's connections", async () => {
    const [foreground, preAuth] = [1, 2].map(() => createAppPool(suite.config.DATABASE_URL, 2)) as [Pool, Pool];
    const own = build([trial], { foreground, preAuth }), shared = port, used = vi.fn();
    try {
      await own.listen({ host: "127.0.0.1", port: 0 });
      port = (own.server.address() as AddressInfo).port;
      const me = await person(), id = await file(me);
      foreground.on("acquire", used);
      expect(await status(me, id)).toBe(200);
      expect(used).not.toHaveBeenCalled();
    } finally {
      port = shared;
      own.server.closeAllConnections();
      await own.close();
      await Promise.all([foreground.end(), preAuth.end()]);
    }
  });

  it("gives no file and keeps no place when Redis is away at either limit", async () => {
    const [me, stranger] = [await person(), await person()], id = await file(me, [me, stranger]);
    const real = Redis.prototype.eval as (...args: unknown[]) => Promise<unknown>;
    for (const [limit, who] of [["fileQuestions", me], ["filesFriend", me], ["filesStranger", stranger]] as const) {
      const away = vi.spyOn(Redis.prototype, "eval").mockImplementation((function (this: Redis, ...args: unknown[]) {
        return String(args[2]).includes(`:${limit}:`) ? Promise.reject(new Error("away")) : real.apply(this, args);
      }) as never);
      expect(shown(await ask(who, id)), limit).toMatchObject({ status: 503, body: '{"error":"internal"}' });
      away.mockRestore();
      await bothPlacesFree(who, id);
    }
  });

  it("counts a friend's file from either side of the pair, and not once the friendship has ended", async () => {
    const [a, b] = [await person(), await person()].sort((x, y) => (x.id < y.id ? -1 : 1)) as [Person, Person];
    await befriend(a, b);
    const counts = (who: Person) => Promise.all(["filesFriend", "filesStranger"].map((name) =>
      redis.get(`${suite.redisPrefix}:limit:${name}:${createHash("sha256").update(who.id).digest("hex")}`)));
    for (const [owner, viewer] of [[a, b], [b, a]] as const) {
      expect(await status(viewer, await file(owner, [viewer]))).toBe(200);
      expect(await counts(viewer)).toEqual(["1", null]);
    }
    await db("UPDATE friendships SET removed_at = now() WHERE account_a = $1", [a.id]);
    expect(await status(a, await file(b, [a]))).toBe(200);
    expect(await counts(a)).toEqual(["1", "1"]);
  });

  it("keeps nothing of the answers that went out on a connection, and cuts none of them late", async () => {
    const me = await person(), id = await file(me), connected = nextConnection();
    const socket = connect(port, "127.0.0.1").on("error", () => {});
    let text = "";
    socket.on("data", (chunk) => { text += chunk; });
    const answers = () => text.split("PRIVATE-BYTES").length - 1, question = questions([[me, `files/${id}`]]);
    try {
      const server = await connected;
      socket.write(question);
      await expect.poll(answers).toBe(1);
      const listeners = server.listenerCount("close"), held = hold();
      socket.write(question);
      await expect.poll(() => held.asked).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 3_300)); // past the time of the first answer
      expect(server.destroyed).toBe(false);
      held.go();
      await expect.poll(answers).toBe(2);
      vi.mocked(files.query).mockRestore();
      for (let n = 3; n <= 12; n++) {
        socket.write(question);
        await expect.poll(answers).toBe(n);
      }
      expect(server.listenerCount("close")).toBe(listeners);
      // The one listener ends whatever still waits, by aborting it: after these answers nothing does.
      const ended = vi.spyOn(AbortController.prototype, "abort");
      server.destroy();
      await once(server, "close");
      expect(ended).not.toHaveBeenCalled();
    } finally {
      socket.destroy();
    }
  });

  it("frees the places of answers queued on a connection that goes, with one listener on it", async () => {
    const [me, other] = [await person(), await person()], id = await file(me);
    const stuck = stuckDiscovery(), connected = nextConnection();
    const socket = deaf([other, "discovery"]);
    try {
      const server = await connected;
      await pause();
      const before = server.listenerCount("close");
      const statements = vi.spyOn(files, "query");
      socket.write(questions(Array<[Person, string]>(6).fill([me, `files/${id}`])));
      await expect.poll(() => statements.mock.calls.length).toBe(2);
      await pause();
      expect(server.listenerCount("close")).toBe(before + 1);
      statements.mockRestore();
      socket.destroy();
      await pause();
      await bothPlacesFree(me, id);
    } finally {
      socket.destroy();
      stuck.open();
    }
  });

  it("gives an answer 3 s and the time of its size at 20 kB/s, from when its statement has settled", async () => {
    const [me, other] = [await person(), await person()], id = await file(me, [me], randomBytes(41_000)); // 5.05 s
    let timedAtLimit: boolean | undefined;
    const stuck = stuckDiscovery((limit) => { if (limit === "filesFriend") timedAtLimit = timed(); });
    const connected = nextConnection(), held = hold();
    const timers = vi.spyOn(globalThis, "setTimeout");
    const timed = () => timers.mock.calls.some((call) => call[1] === 5_050);
    const socket = deaf([other, "discovery"], [me, `files/${id}`]);
    try {
      const server = await connected;
      // The time of the cut is taken where it happens; the poll below only watches that it does.
      let closed = 0;
      server.prependOnceListener("close", () => { closed = performance.now(); });
      await expect.poll(() => held.asked).toBe(1);
      await pause(); // the statement's time is not taken from the answer's
      expect(timed()).toBe(false);
      const began = performance.now();
      held.go();
      await expect.poll(() => closed, { timeout: 9_000 }).toBeGreaterThan(0);
      const took = closed - began;
      // The answer's time runs already when the second limit is asked.
      expect(timedAtLimit).toBe(true);
      expect(took).toBeGreaterThan(4_500);
      expect(took).toBeLessThan(6_500);
    } finally {
      socket.destroy();
      stuck.open();
    }
  });
});
