// T-056 A7: the one route that gives a file out. Its kind `trial` exists only in this file's own schema.
import { createHash, randomBytes } from "node:crypto";
import { request, type IncomingHttpHeaders } from "node:http";
import { connect, type AddressInfo } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { Redis } from "ioredis";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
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

  const build = (fileKinds: ServedKind[]) => buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, fileKinds,
    pools: { foreground: suite.pool, maintenance: suite.pool, delivery: suite.pool, preAuth: suite.pool, files },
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
  afterEach(() => { vi.restoreAllMocks(); });

  async function person(status = "active") {
    const id = newOpaqueId("acct"), token = `yr1_${randomBytes(32).toString("base64url")}`;
    await db(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, '2026-12-16', true)`, [id]);
    await db("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')",
      [createHash("sha256").update(token).digest("hex"), id]);
    if (status === "closed") {
      await db("UPDATE accounts SET status = 'closed', closed_at = now(), line_id = id, install_hash = NULL WHERE id = $1", [id]);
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
        headers: who ? { authorization: `Bearer ${who.token}` } : {} }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(chunk)).on("error", reject).on("end", () =>
          resolve({ status: response.statusCode!, headers: response.headers, body: Buffer.concat(chunks) }));
      });
      sent.on("error", reject).end();
    });
    answer.catch(() => {});
    return { sent, answer };
  }
  const ask = (who: Person | undefined, id: string) => open(who, id).answer;
  const status = async (who: Person, id: string) => (await ask(who, id)).status;
  // What a refusal shows. Only the time and the connection's own headers may differ.
  const shown = ({ status, headers: { date, connection, "keep-alive": alive, ...headers }, body }: Answer) =>
    ({ status, headers, body: body.toString() });
  // Stops every statement of the route, before or after the database has run it.
  function hold(when: "before" | "after" = "after") {
    const real = files.query.bind(files) as (...args: unknown[]) => Promise<unknown>;
    const go = gate(), held = { asked: 0, go: go.open };
    vi.spyOn(files, "query").mockImplementation((async (...args: unknown[]) => {
      const result = when === "after" ? await real(...args) : undefined;
      ++held.asked;
      await go.opened;
      return when === "after" ? result : real(...args);
    }) as never);
    return held;
  }
  const pause = () => new Promise((resolve) => setTimeout(resolve, 300));
  // A connection that asks and reads nothing.
  function deaf(who: Person, ...ids: string[]) {
    const socket = connect(port, "127.0.0.1").on("error", () => {});
    socket.pause();
    socket.write(ids.map((id) => `GET /v1/files/${id} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${who.token}\r\n\r\n`).join(""));
    return socket;
  }
  // Both of a person's places are free: two new questions reach the database together.
  async function bothPlacesFree(who: Person, id: string) {
    const held = hold(), two = [ask(who, id), ask(who, id)];
    await expect.poll(() => held.asked, { timeout: 1_500 }).toBe(2);
    held.go();
    expect((await Promise.all(two)).map((answer) => answer.status)).toEqual([200, 200]);
    vi.mocked(files.query).mockRestore();
  }

  it("does not start with a kind that has no rule or no type", () => {
    for (const wrong of [{ read: undefined }, { read: () => "" }, { type: undefined }, { type: "text html" },
      { name: "a' THEN true --" }]) {
      expect(() => build([{ ...trial, ...wrong } as ServedKind])).toThrow("a kind of file is wrong");
    }
    expect(() => build([trial, trial])).toThrow("a kind of file is wrong");
  });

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
    await app.ready();
  });

  it("refuses a sign-in as every route does", async () => {
    const me = await person(), id = await file(me);
    expect(await status((await person("suspended")), id)).toBe(403);
    expect(await status((await person("closed")), id)).toBe(401);
    expect((await ask(undefined, id)).status).toBe(401);
  });

  it("lets nothing through that a mark or the rule refuses between the question and the statement", async () => {
    const [me, viewer] = [await person(), await person()];
    for (const change of ["UPDATE files SET taken_down_at = now() WHERE id = $1", "DELETE FROM may WHERE file_id = $1"]) {
      const id = await file(me, [viewer]), held = hold("before"), answer = ask(viewer, id);
      await expect.poll(() => held.asked).toBe(1);
      await db(change, [id]);
      held.go();
      expect((await answer).status).toBe(404);
      vi.mocked(files.query).mockRestore();
    }
  });

  it("reads no byte of a refused file", async () => {
    const [me, viewer] = [await person(), await person()];
    const bytes = randomBytes(LARGEST);
    const allowed = await file(me, [viewer], bytes), refused = await file(me, [], bytes);
    const unknown = await file(me, [viewer], bytes, "other");
    const sent = vi.spyOn(files, "query");
    expect(await status(viewer, allowed)).toBe(200);
    const statement = (sent.mock.calls[0] as unknown[])[0] as string;
    expect(statement).toContain("ELSE false");
    // The blocks of the large values that this transaction alone has asked for.
    const touched = async (id: string) => {
      const client = await suite.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(statement, [viewer.id, id]).then(({ rows }) => rows.map((row) => row.bytes.length));
        const { rows } = await client.query<{ n: string }>(`SELECT pg_stat_get_xact_blocks_fetched(reltoastrelid) AS n
          FROM pg_class WHERE oid = 'file_bytes'::regclass`);
        return Number(rows[0]!.n);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    };
    expect(await touched(allowed)).toBeGreaterThan(10);
    expect([await touched(refused), await touched(unknown)]).toEqual([0, 0]);
  });

  it("counts every question first, then by who asks, and a refused one only in the first count", async () => {
    const key = (name: string, who: Person) =>
      `${suite.redisPrefix}:limit:${name}:${createHash("sha256").update(who.id).digest("hex")}`;
    const [me, friend, stranger] = [await person(), await person(), await person()];
    await befriend(me, friend);
    const id = await file(me, [me, friend, stranger]);
    const counts = (who: Person) => Promise.all(["fileQuestions", "filesStranger", "filesFriend"]
      .map((name) => redis.get(key(name, who))));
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

  it("has two places for a person: the third waits and then goes, or is told 503 after 2 s", async () => {
    const me = await person(), id = await file(me);
    let held = hold();
    const two = [ask(me, id), ask(me, id)];
    await expect.poll(() => held.asked).toBe(2);
    const third = ask(me, id);
    await pause();
    expect(held.asked).toBe(2);
    held.go();
    expect((await Promise.all([...two, third])).map((answer) => answer.status)).toEqual([200, 200, 200]);
    vi.mocked(files.query).mockRestore();

    held = hold();
    const again = [ask(me, id), ask(me, id)];
    await expect.poll(() => held.asked).toBe(2);
    const began = Date.now();
    expect(await status(me, id)).toBe(503);
    expect(Date.now() - began).toBeGreaterThan(1_900);
    expect(held.asked).toBe(2);
    held.go();
    await Promise.all(again);
  });

  it("has 16 places on the server: the 17th waits", async () => {
    const people = await Promise.all(Array.from({ length: 9 }, () => person()));
    const ids = await Promise.all(people.map((who) => file(who)));
    const held = hold();
    const sixteen = people.slice(0, 8).flatMap((who, i) => [ask(who, ids[i]!), ask(who, ids[i]!)]);
    await expect.poll(() => held.asked, { timeout: 5_000 }).toBe(16);
    const next = ask(people[8]!, ids[8]!);
    await pause();
    expect(held.asked).toBe(16);
    held.go();
    expect([...await Promise.all(sixteen), await next].map((answer) => answer.status)).toEqual(Array(17).fill(200));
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

  it("frees the place of an answer that waits behind another on a connection that goes", async () => {
    const me = await person(), id = await file(me);
    const held = gate(), real = files.query.bind(files) as (...args: unknown[]) => Promise<unknown>;
    let asked = 0;
    // The first statement stops, the second runs: its answer is queued behind the first's.
    vi.spyOn(files, "query").mockImplementation((async (...args: unknown[]) => {
      const result = await real(...args);
      if (++asked === 1) await held.opened;
      return result;
    }) as never);
    const socket = deaf(me, id, id);
    await expect.poll(() => asked).toBe(2);
    await pause();
    socket.destroy();
    await pause();
    held.open();
    vi.mocked(files.query).mockRestore();
    await bothPlacesFree(me, id);
  });

  it("gives the connection of the database back before the bytes go out", async () => {
    const me = await person(), id = await file(me, [me], randomBytes(LARGEST));
    const socket = deaf(me, ...Array<string>(12).fill(id));
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect([files.totalCount > 0, files.totalCount - files.idleCount, files.waitingCount]).toEqual([true, 0, 0]);
    socket.destroy();
    await bothPlacesFree(me, id);
  });

  it("gives an answer 3 s and its size at 20 kB/s", async () => {
    const me = await person(), id = await file(me, [me], randomBytes(LARGEST));
    const timers = vi.spyOn(globalThis, "setTimeout");
    expect((await ask(me, id)).body.length).toBe(LARGEST);
    expect(timers.mock.calls.map((call) => call[1])).toContain(3_000 + LARGEST / 20);
  });

  it("says nothing of the database's error", async () => {
    const me = await person(), id = await file(me);
    vi.spyOn(files, "query").mockRejectedValue(new Error(`PRIVATE ${id} ${me.id}`) as never);
    logs.length = 0;
    expect(shown(await ask(me, id))).toMatchObject({ status: 503, body: '{"error":"internal"}' });
    await expect.poll(() => logs.join("")).toContain("/v1/files/:fileId");
    expect(logs.join("")).not.toMatch(new RegExp(`PRIVATE|${id}|${me.id}`));
  });
});
