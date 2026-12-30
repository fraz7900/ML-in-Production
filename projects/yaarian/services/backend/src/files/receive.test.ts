// T-056 A6: taking a file in. No route of the server uses the receiver yet: these tests bring their own.
import { createHash, randomBytes } from "node:crypto";
import type { Socket } from "node:net";

import { MAX_FILE_BYTES, newOpaqueId } from "@yaarian/shared";
import { Redis } from "ioredis";
import type { PoolClient } from "pg";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { FAST, person, phone, picture, server, trickle, upload, useReceiveSuite, type Phone,
  type Sent } from "./test-receive.js";
import { gate, loose, stored, suite } from "./test-store.js";
import { Admission } from "../admission.js";
import { SignInLine } from "../auth/sign-in-line.js";
import { RateLimiter } from "../limits.js";
import { skipDbTests } from "../test-db.js";

// The server's own logger lets no failure of its output through, so a word that cannot be said is made here.
const words = vi.hoisted(() => ({ fail: false }));
vi.mock("../logging.js", async (original) => {
  const real = await original<typeof import("../logging.js")>();
  return { ...real, createLogging: (write: (line: string) => void) => {
    const made = real.createLogging(write);
    return { ...made, warnNotice: (code: Parameters<typeof made.warnNotice>[0]) => {
      if (words.fail) throw new Error("no word");
      made.warnNotice(code);
    } };
  } };
});

const BODY = Buffer.alloc(10, 1);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const answerOf = async (to: ReturnType<typeof upload>) => {
  const { status, body } = await to.answer();
  return status === 200 ? "200" : `${status} ${body.error}`;
};
// Files that lie in the store already, of exactly this many bytes in all.
async function fill(bytes: number) {
  const { id } = await person();
  for (let n = 0; bytes > 0; n++, bytes -= MAX_FILE_BYTES) {
    await suite.pool.query(`WITH f AS (INSERT INTO files (id, owner_id, kind, upload_key, digest, size)
        VALUES ($1 || $3, $1, 'trial', $3, 'd', $2) RETURNING id, size)
      INSERT INTO file_bytes SELECT id, convert_to(repeat('x', size), 'UTF8') FROM f`,
    [id, Math.min(bytes, MAX_FILE_BYTES), `filled${n}`]);
  }
}
const FULL_AT = 943_718; // 90 % of 1 MB, rounded down
// A store of 1 MB. One line's share of it is small, so only the cases about a full store use it.
const SMALL = { FILES_MAX_TOTAL_MB: 1 };
// For a wait that spans a sign-in, which may be slow on a busy computer.
const SIGNED = { timeout: 5_000 };

describe.skipIf(skipDbTests)("T-056 A6: the stage before the body (requires compose)", () => {
  useReceiveSuite();

  const NO_LENGTH = { "content-length": undefined };
  it.each<[string, Sent, string]>([
    ["another type", { headers: { "content-type": "image/png" } }, "415 bad_request"],
    ["a type with a parameter", { headers: { "content-type": "image/jpeg; q=1" } }, "415 bad_request"],
    ["no type", { headers: { "content-type": undefined } }, "415 bad_request"],
    ["no length", { headers: NO_LENGTH }, "411 bad_request"],
    ["chunks", { headers: { ...NO_LENGTH, "transfer-encoding": "chunked" } }, "411 bad_request"],
    ["one byte too many", { length: 100_001 }, "413 bad_request"],
    ["no byte", { headers: { "content-length": "0" } }, "400 invalid_request"],
    ["no key", { headers: { "yaarian-upload-key": undefined } }, "400 invalid_request"],
    ["a wrong key", { headers: { "yaarian-upload-key": "short" } }, "400 invalid_request"],
    // Two faults: the earlier row answers.
    ["a wrong type and no sign-in", { headers: { "content-type": "a/b", authorization: undefined } }, "415 bad_request"],
    ["no length and no sign-in", { headers: { ...NO_LENGTH, authorization: undefined } }, "411 bad_request"],
    ["too long and no sign-in", { length: 100_001, headers: { authorization: undefined } }, "413 bad_request"],
    ["a wrong key and no sign-in", { headers: { "yaarian-upload-key": "x", authorization: undefined } }, "400 invalid_request"],
    ["no sign-in", { headers: { authorization: undefined } }, "401 unauthorized"],
  ])("refuses %s without its body", async (_name, sent, expected) => {
    const { port, places } = await server();
    const to = upload(port, await person(), sent);
    expect(await answerOf(to)).toBe(expected);
    expect(places.taken).toBe(0);
  });

  it("takes a file of exactly the kind's size, and holds the common limit whatever the kind says", async () => {
    const me = await person();
    const exact = await server();
    expect(await answerOf(upload(exact.port, me, { body: Buffer.alloc(100_000, 1) }))).toBe("200");
    const wide = await server({ kind: { ...picture, maxBytes: 10_000_000 } });
    expect(await answerOf(upload(wide.port, me, { length: MAX_FILE_BYTES + 1 }))).toBe("413 bad_request");
    expect([exact.places.taken, (await stored()).files]).toEqual([0, 1]);
  });

  it("asks after the sign-in: suspended, profile, tries, store, place, in this order", async () => {
    const { port, places } = await server({ config: SMALL });
    await fill(1_000_000);
    const [barred, bare, me] = [await person({ status: "suspended", profile: false }), await person({ profile: false }),
      await person()];
    expect(await answerOf(upload(port, barred))).toBe("403 suspended");
    for (let n = 0; n < 11; n++) expect(await answerOf(upload(port, bare))).toBe("409 conflict");
    for (let n = 0; n < 10; n++) expect(await answerOf(upload(port, me))).toBe("503 files_full");
    expect(await answerOf(upload(port, me))).toBe("429 rate_limited");
    for (const who of ["a", "b", "c", "d"]) places.take(who);
    expect(await answerOf(upload(port, await person()))).toBe("503 files_full");
  }, 60_000); // two dozen sign-ins, one after another

  it("answers 503 when the tries cannot be counted", async () => {
    const { port } = await server({ config: { REDIS_URL: "redis://127.0.0.1:1" } });
    expect(await answerOf(upload(port, await person()))).toBe("503 internal");
  });

  it.each([[false, FULL_AT], [true, 1_048_576]])(
    "is full for a new key from the byte that does not fit (last tenth: %s)", async (lastTenth, limit) => {
      await fill(limit - BODY.length);
      const kind = { ...picture, lastTenth };
      const me = await person();
      expect(await answerOf(upload((await server({ kind, config: SMALL })).port, me, { body: BODY }))).toBe("200");
      await suite.pool.query("DELETE FROM files");
      await fill(limit - BODY.length + 1);
      const second = await server({ kind, config: SMALL });
      // Only the head is sent: the answer comes before any byte of the body.
      expect(await answerOf(upload(second.port, await person(), { length: BODY.length }))).toBe("503 files_full");
      expect(second.lines.filter((line) => line.includes('"error":"files_full"')).length).toBeGreaterThan(0);
    });

  it("lets a known key pass a full store, and answers with its id", async () => {
    const me = await person();
    const first = await upload((await server()).port, me, { body: BODY }).answer();
    await fill(1_000_000);
    const { port } = await server({ config: SMALL });
    const again = await upload(port, me, { body: BODY }).answer();
    expect([again.status, again.body]).toEqual([200, first.body]);
  });

  it("asks for the sum once for all who wait, and again when it is old", async () => {
    const { port, held } = await server({ times: { sumMs: 500 } });
    const sums = () => held.asked.filter((text) => text.includes("sum(size)")).length;
    held.state.hold = /sum\(size\)/;
    const phones = [upload(port, await person()), upload(port, await person()), upload(port, await person())];
    await expect.poll(() => held.asked.filter((text) => text.includes("upload_key")).length, SIGNED).toBe(3);
    held.open();
    await expect.poll(sums).toBe(1);
    phones.forEach((to) => to.leave());
    await new Promise((resolve) => setTimeout(resolve, 600));
    upload(port, await person());
    await expect.poll(sums, SIGNED).toBe(2);
  });

  it("ends the stage with 503 when no connection for files is free in its time", async () => {
    const { port, files, places } = await server({ filesMax: 1, times: { stageMs: 300 } });
    const busy = await files.connect();
    try {
      expect(await answerOf(upload(port, await person()))).toBe("503 internal");
    } finally {
      busy.release();
    }
    expect(places.taken).toBe(0);
  });

  it("keeps 300 strangers off the connections of chat", async () => {
    const { app, port, foreground, lines, preAuth, occupy } = await server();
    const entered = vi.spyOn(SignInLine.prototype, "run");
    let taken = 0;
    foreground.on("acquire", () => { taken++; });
    const nobody = { id: newOpaqueId("acct"), token: `yr1_${"A".repeat(43)}` };
    const me = await person();
    // The sign-in's connections are held until the chat request is in the line, beside all the strangers that may wait:
    // one that looks up and eight behind it. So the other 291 are answered first, and nine lookups come before the chat.
    const releases = await occupy(preAuth, 2);
    let answered = 0;
    const strangers = Array.from({ length: 300 }, () => upload(port, nobody))
      .map((to) => answerOf(to).finally(() => { answered++; }));
    await expect.poll(() => answered, SIGNED).toBeGreaterThanOrEqual(291);
    const line = entered.mock.contexts[0] as SignInLine;
    expect(line.counts()).toEqual([1, 0, 8]);
    const chat = app.inject({ method: "GET", url: "/v1/friendships", headers: { authorization: `Bearer ${me.token}` } });
    await expect.poll(() => entered.mock.calls.length, SIGNED).toBe(301);
    expect(line.counts()).toEqual([1, 0, 9]);
    releases.forEach((release) => release());
    const answers = await Promise.all(strangers);
    // One unknown key holds only a few places in the sign-in line (D-614): the others get the line's 503 at once.
    const asked = answers.filter((answer) => answer === "401 unauthorized").length;
    const refused = answers.filter((answer) => answer === "503 internal").length;
    expect([asked + refused, asked > 0, refused > 0]).toEqual([300, true, true]);
    // The reply does not say why: the log has the word of a full line for each of those.
    await vi.waitFor(() => expect(lines.filter((line) => line.includes("database_pool_full"))).toHaveLength(refused));
    expect((await chat).statusCode).toBe(200);
    // The connections that were taken are the chat request's own.
    const ofChat = taken;
    await app.inject({ method: "GET", url: "/v1/friendships", headers: { authorization: `Bearer ${me.token}` } });
    expect(ofChat).toBe(taken - ofChat);
  });

  it("reads pictures in its own scope only", async () => {
    const { app } = await server();
    const sent = await app.inject({ method: "POST", url: "/v1/accounts", headers: { "content-type": "image/jpeg" },
      payload: BODY });
    expect(sent.statusCode).toBe(415);
  });

  it("does not start without a total, or with a kind that names no type", async () => {
    await expect(server({ config: { FILES_MAX_TOTAL_MB: undefined } })).rejects.toThrow("the total for files is wrong");
    const wrong = [[], ["JPEG"], ["image/jpeg; q=1"]].map((types) => ({ ...picture, types }));
    // With what giving out needs, so that only the receiver can refuse it.
    for (const kind of [{ ...loose, name: "trial", type: picture.type, read: picture.read }, ...wrong]) {
      await expect(server({ kind })).rejects.toThrow("a kind of file is wrong");
    }
  });

  // Behind an answer that is not read the connection stays after the 503: here only the stage's time can stop it.
  it.each(["sign-in", "profile_set", "tries", "upload_key", "sum\\(size\\)"])(
    "goes no further when its time is over after %s", async (wait) => {
      // A late cut: between the refusal and the cut there is time to look.
      const { app, port, held, preAuth, lines, reach, refused, gated } = await server({
        times: { stageMs: 4_000, cutMs: 3_000 }, config: SMALL });
      await fill(1_000_000);
      const who = await person(), go = gated(), reached = gate(), signedIn = gate();
      // The server's socket, watched from before the phone connects.
      let there = true, line: Socket | undefined;
      app.server.on("connection", (socket) => { line = socket; socket.once("close", () => { there = false; }); });
      const to = phone(port);
      // The admitted sign-in gives its turn back once it has gone on to its end.
      const acquire = Admission.prototype.acquire;
      vi.spyOn(Admission.prototype, "acquire").mockImplementation(async function (this: Admission, ...args) {
        const release = await acquire.apply(this, args);
        return () => { release(); signedIn.open(); };
      });
      const real = RateLimiter.prototype.check;
      const tries = vi.spyOn(RateLimiter.prototype, "check").mockImplementation(async function (this: RateLimiter, ...args) {
        await real.apply(this, args);
        if (wait === "tries") { reached.open(); await go.opened; }
      });
      const done = () => [held.asked.length, tries.mock.calls.filter(([, subject]) => subject === who.id).length];
      // The sign-in is held once it has its connection. A wait for one would end by itself after 2.5 s.
      if (wait === "sign-in") {
        const connect = preAuth.connect.bind(preAuth) as () => Promise<PoolClient>;
        vi.spyOn(preAuth, "connect").mockImplementation((async () => {
          const client = await connect();
          reached.open();
          await go.opened;
          return client;
        }) as never);
      }
      if (wait !== "sign-in" && wait !== "tries") held.state.hold = new RegExp(wait);
      to.socket.pause();
      to.socket.cork();
      to.write("GET /test/big HTTP/1.1\r\nhost: x\r\n\r\n");
      upload(port, who, { on: to });
      to.socket.uncork();
      await reach(wait === "sign-in" || wait === "tries" ? reached.opened : held.reached);
      const before = done();
      await refused; // the time of the stage is over
      await pause(150);
      expect([there, line?.destroyed]).toEqual([true, false]);
      go.open();
      held.open();
      if (wait === "sign-in") await signedIn.opened;
      await pause(300);
      expect(done()).toEqual(before);
      expect(lines.filter((line) => line.includes("files_full"))).toEqual([]);
      to.leave();
    });

  it("asks nothing further for a phone that left while the sign-in waited for a connection", async () => {
    const { app, port, places, held, preAuth, occupy } = await server();
    const gone = gate(), me = await person(), tries = vi.spyOn(RateLimiter.prototype, "check");
    app.server.on("connection", (socket) => socket.once("close", gone.open));
    const [first, second] = await occupy(preAuth, 2);
    const to = upload(port, me);
    await expect.poll(() => preAuth.waitingCount, SIGNED).toBe(1);
    to.leave();
    await gone.opened;
    first!();
    // The sign-in had begun: once it has its connection it ends unused, with no statement sent, and gives it back.
    await expect.poll(() => [preAuth.waitingCount, preAuth.idleCount]).toEqual([0, 1]);
    await pause(200);
    second!();
    expect([held.asked.length, tries.mock.calls.filter(([, subject]) => subject === me.id), places.taken,
      preAuth.totalCount - preAuth.idleCount]).toEqual([0, [], 0, 0]);
  });

  // D-616, F-T-056-845: the save reads the session again, and a refusal there ends the key's place in front too.
  it.each<[string, string, number, number[]]>([
    ["suspended", "UPDATE accounts SET status = 'suspended' WHERE id = $1", 403, [1, 0, 2]],
    ["banned", "UPDATE accounts SET status = 'banned' WHERE id = $1", 403, [1, 0, 2]],
    ["signed out", "DELETE FROM sessions WHERE account_id = $1", 401, [1, 0, 2]],
    ["active", "SELECT $1::text", 200, [1, 1, 1]],
  ])("orders the next request by what the save saw: %s", async (_state, change, status, waiting) => {
    const { app, port, places, preAuth, occupy } = await server();
    const entered = vi.spyOn(SignInLine.prototype, "run"), me = await person(), nobody = `yr1_${"B".repeat(43)}`;
    const to = upload(port, me);
    await expect.poll(() => places.taken, SIGNED).toBe(1);
    await suite.pool.query(change, [me.id]);
    to.write(BODY);
    expect((await to.answer()).status).toBe(status);
    const line = entered.mock.contexts[0] as SignInLine, releases = await occupy(preAuth, 2);
    const ask = (token: string) => app.inject({ method: "GET", url: "/v1/friendships",
      headers: { authorization: `Bearer ${token}` } }).then((reply) => reply.statusCode);
    const first = ask(nobody);
    await expect.poll(() => line.counts()).toEqual([1, 0, 0]);
    const second = ask(nobody);
    await expect.poll(() => line.counts()).toEqual([1, 0, 1]);
    const mine = ask(me.token);
    await expect.poll(() => line.counts()).toEqual(waiting);
    releases.forEach((release) => release());
    expect(await Promise.all([first, second, mine])).toEqual([401, 401, status]);
  });

  it("asks an old sum anew once for all who wait", async () => {
    const { port, held, reach } = await server({ times: { sumMs: 2_000, stageMs: 10_000 }, config: SMALL });
    const count = (part: string, of = held.asked) => of.filter((text) => text.includes(part)).length;
    held.state.hold = /sum\(size\)/;
    const phones = [upload(port, await person()), upload(port, await person())];
    await reach();
    // Both have their key's answer and have gone on: they wait for the one sum, which is not old yet.
    await expect.poll(() => count("upload_key", held.answered), SIGNED).toBe(2);
    await new Promise(setImmediate);
    expect(count("sum(size)")).toBe(1);
    await fill(1_000_000);
    await pause(2_100);
    held.open();
    for (const to of phones) expect(await answerOf(to)).toBe("503 files_full");
    expect(count("sum(size)")).toBe(2);
  });

  it("tells all who wait when the sum asked anew fails", async () => {
    const { port, held, reach } = await server({ times: { sumMs: 2_000, stageMs: 10_000 }, config: SMALL });
    const count = (part: string, of = held.asked) => of.filter((text) => text.includes(part)).length;
    held.state.hold = /sum\(size\)/;
    const phones = [upload(port, await person()), upload(port, await person())];
    await reach();
    await expect.poll(() => count("upload_key", held.answered), SIGNED).toBe(2);
    await new Promise(setImmediate);
    expect(count("sum(size)")).toBe(1);
    await fill(1_000_000);
    const real = held.pool.query.bind(held.pool) as (text: string, values?: unknown[]) => Promise<unknown>;
    // Every sum asked from here on fails: a caller who came only after the shared one had failed would ask a third.
    Object.assign(held.pool, { query: async (text: string, values?: unknown[]) => {
      const answer = await real(text, values);
      if (text.includes("sum(size)")) throw new Error("no");
      return answer;
    } });
    await pause(2_100);
    held.open();
    expect(await Promise.all(phones.map(answerOf))).toEqual(["500 internal", "500 internal"]);
    expect(count("sum(size)")).toBe(2);
  });
});

describe.skipIf(skipDbTests)("T-056 A6: refusals and speed (requires compose)", () => {
  useReceiveSuite();

  it("closes a refused request while its body still comes, and keeps none of it", async () => {
    const { app, port } = await server();
    let read = 0;
    app.server.on("connection", (socket) => socket.once("close", () => { read = socket.bytesRead; }));
    const to = upload(port, undefined, { length: 100_000, headers: { "content-type": "image/png" } });
    const sending = trickle(to, 100_000, 20_000);
    const reply = await to.answer();
    expect([reply.status, reply.head.includes("connection: close")]).toEqual([415, true]);
    expect(await to.closed - reply.at).toBeLessThan(1_500);
    await sending;
    await expect.poll(() => read).toBeGreaterThan(0);
    expect(read).toBeLessThan(40_000);
  });

  it.each([["just above the speed", 23_000, "200"], ["at half the speed", 10_000, "408 bad_request"]])(
    "judges a body %s", async (_name, perSecond, expected) => {
      const { port, places } = await server({ times: FAST });
      const to = upload(port, await person(), { length: 30_000 });
      // The body begins when the stage is over, so that nothing of it has piled up before.
      await expect.poll(() => places.taken, { ...SIGNED, interval: 5 }).toBe(1);
      void trickle(to, 30_000, perSecond);
      expect(await answerOf(to)).toBe(expected);
      await expect.poll(() => places.taken).toBe(0);
    });

  it("counts what came with the head", async () => {
    const { port } = await server({ times: FAST });
    const to = upload(port, await person(), { body: Buffer.alloc(12_000, 1), length: 14_000 });
    await new Promise((resolve) => setTimeout(resolve, 600));
    to.write(Buffer.alloc(2_000, 1));
    expect(await answerOf(to)).toBe("200");
  });

  it("counts this body and not the connection: a body that stops is cut after the first seconds", async () => {
    const { port, places } = await server({ times: FAST });
    const to = upload(port, await person(), { body: Buffer.alloc(40_000, 1) });
    expect(await answerOf(to)).toBe("200");
    upload(port, await person(), { length: 30_000, on: to });
    await expect.poll(() => places.taken, { ...SIGNED, interval: 5 }).toBe(1);
    const started = performance.now(); // the body is awaited from here on
    const reply = await to.answer();
    expect([reply.status, reply.head.includes("connection: close")]).toEqual([408, true]);
    // The server's 300 ms of grace run from a little before the clock here was started.
    expect(reply.at - started).toBeGreaterThan(250);
    expect(reply.at - started).toBeLessThan(1_200);
    await to.closed;
    expect(places.taken).toBe(0);
  });

  it("frees the place and cuts when the refusal waits behind an answer that is not read", async () => {
    // A long wait before the cut: within it only the failed read can have freed the place.
    const { app, port, places } = await server({ times: { ...FAST, cutMs: 2_500 } });
    let line: Socket | undefined;
    app.server.on("connection", (socket) => { line = socket; });
    const to = phone(port);
    to.socket.pause();
    const who = await person();
    // One write: a request of another route with a large answer, then the head of an upload whose body never comes.
    to.socket.cork();
    to.write("GET /test/big HTTP/1.1\r\nhost: x\r\n\r\n");
    upload(port, who, { length: 30_000, on: to });
    to.socket.uncork();
    await expect.poll(() => places.taken, { ...SIGNED, interval: 10 }).toBe(1);
    await expect.poll(() => places.taken, { timeout: 1_500 }).toBe(0);
    await expect.poll(() => line!.destroyed, { timeout: 4_000 }).toBe(true);
    to.leave();
  });
});

describe.skipIf(skipDbTests)("T-056 A6: the places (requires compose)", () => {
  useReceiveSuite();

  it("holds one for a person and four for all, from the head until the work has ended", async () => {
    // No body comes here: a late cut for its speed, so that the places stay while the others sign in.
    const { port, places } = await server({ times: { graceMs: 30_000 } });
    const me = await person();
    const first = upload(port, me);
    await expect.poll(() => places.taken, SIGNED).toBe(1);
    expect(await answerOf(upload(port, me))).toBe("503 internal");
    const others = [upload(port, await person()), upload(port, await person())];
    await expect.poll(() => places.taken, SIGNED).toBe(3);
    // Two at once for the last one.
    const two = [upload(port, await person()), upload(port, await person())];
    expect(await Promise.race(two.map(answerOf))).toBe("503 internal");
    expect(places.taken).toBe(4);
    expect(await answerOf(upload(port, await person()))).toBe("503 internal");
    // Gone during the body.
    [first, ...others, ...two].forEach((to) => to.leave());
    await expect.poll(() => places.taken).toBe(0);
  });

  it("takes none for a phone that left while the stage still asked", async () => {
    const { app, port, places, held, reach } = await server();
    const gone = gate(), take = vi.spyOn(places, "take");
    app.server.on("connection", (socket) => socket.once("close", gone.open));
    held.state.hold = /sum\(size\)/;
    const to = upload(port, await person());
    await reach();
    to.leave();
    await gone.opened;
    held.open();
    await pause(100);
    expect([take.mock.calls.length, places.taken]).toEqual([0, 0]);
  });

  it("frees none for a phone that left just after the last question", async () => {
    const { port, places, held, reach } = await server();
    held.state.hold = /sum\(size\)/;
    const to = upload(port, await person());
    await reach();
    held.open();
    await new Promise((resolve) => setTimeout(resolve, 50));
    to.leave();
    // Not polled: none is taken yet either way. A place that is taken late, and kept, shows only afterwards.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(places.taken).toBe(0);
  });

  it("keeps the place of a phone that left during the save, until the save has settled", async () => {
    const reached = gate();
    const { port, places, reach, gated } = await server({ kind: { ...picture,
      use: async () => { reached.open(); await go.opened; } } });
    const go = gated();
    const me = await person();
    const to = upload(port, me, { body: BODY });
    await reach(reached.opened);
    to.leave();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect([places.taken, await answerOf(upload(port, me))]).toEqual([1, "503 internal"]);
    go.open();
    await expect.poll(() => places.taken).toBe(0);
    expect((await stored()).files).toBe(1);
  });

  it("frees the place after a throw", async () => {
    let fail = true;
    const { port, places } = await server({ kind: { ...picture,
      use: async () => { if (fail) { fail = false; throw new Error("no"); } } } });
    const me = await person();
    expect(await answerOf(upload(port, me, { body: BODY }))).toBe("503 internal");
    expect(places.taken).toBe(0);
    expect(await answerOf(upload(port, me, { body: BODY }))).toBe("200");
  });

  it("judges the age of the sum when it is used: one grown old while waited for is asked anew", async () => {
    const { port, held, reach } = await server({ times: { sumMs: 300 }, config: SMALL });
    held.state.hold = /sum\(size\)/;
    // No body: only the stage can give this refusal, not the store's exact count.
    const to = upload(port, await person());
    await reach(); // the sum of the empty store is taken, and not yet given
    await fill(1_000_000);
    await pause(400);
    held.open();
    expect(await answerOf(to)).toBe("503 files_full");
  });

  it.each(["its time is over", "the phone has left"])("asks nothing further once %s, and counts no try", async (why) => {
    const late = why === "its time is over";
    const { app, port, held, reach } = await server({ times: late ? { stageMs: 4_000 } : {} });
    const gone = gate();
    app.server.on("connection", (socket) => socket.once("close", gone.open));
    const tries = vi.spyOn(RateLimiter.prototype, "check");
    held.state.hold = /profile_set/;
    const me = await person(), to = upload(port, me);
    await reach();
    if (late) {
      expect(await answerOf(to)).toBe("503 internal");
    } else {
      to.leave();
      await gone.opened;
    }
    held.open();
    await pause(200); // nothing outside shows that the stage has settled
    expect([held.asked.length, tries.mock.calls.filter(([, subject]) => subject === me.id)]).toEqual([1, []]);
  });

  it("says files_full once for several refusals, and not on their request lines", async () => {
    const { port, lines } = await server({ config: SMALL });
    await fill(1_000_000);
    for (let n = 0; n < 2; n++) expect(await answerOf(upload(port, await person()))).toBe("503 files_full");
    await expect.poll(() => lines.filter((line) => line.includes('"method"')).length).toBe(2);
    expect(lines.filter((line) => !line.includes('"method"'))).toEqual(['{"error":"files_full"}\n']);
    expect(lines.filter((line) => line.includes("files_full"))).toHaveLength(1);
  });

  it("still answers files_full when the word cannot be said, and keeps no place", async () => {
    const { port, places } = await server({ config: SMALL });
    await fill(1_000_000);
    words.fail = true;
    onTestFinished(() => { words.fail = false; });
    expect(await answerOf(upload(port, await person()))).toBe("503 files_full");
    expect(places.taken).toBe(0);
  });

  it("gives a file that was sent in out again, to its owner and to nobody else", async () => {
    const { port } = await server();
    const [me, other] = [await person(), await person()], body = randomBytes(1_000);
    const sent = await upload(port, me, { body }).answer();
    expect(sent.status).toBe(200);
    const get = (who: typeof me) => fetch(`http://127.0.0.1:${port}/v1/files/${sent.body.id}`,
      { headers: { authorization: `Bearer ${who.token}` } });
    const mine = await get(me);
    expect([mine.status, mine.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect(Buffer.from(await mine.arrayBuffer()).equals(body)).toBe(true);
    const theirs = await get(other);
    expect(theirs.status).toBe(404);
    // True or false, so that a wrong answer prints nothing of what it holds.
    expect((await theirs.text()) === '{"error":"not_found"}').toBe(true);
  });

  it("frees the place once the body cannot be read, also when the answer cannot leave", async () => {
    const { port, places } = await server({ times: { graceMs: 300, tickMs: 100 } });
    const to = phone(port);
    to.socket.pause();
    const who = await person();
    // One write: a request whose large answer is not read, then the head of an upload whose body never comes.
    to.socket.cork();
    to.write("GET /test/big HTTP/1.1\r\nhost: x\r\n\r\n");
    upload(port, who, { length: 30_000, on: to });
    to.socket.uncork();
    await expect.poll(() => places.taken, { ...SIGNED, interval: 10 }).toBe(1);
    await expect.poll(() => places.taken, { timeout: 1_500 }).toBe(0);
    to.leave();
  });
});

describe.skipIf(skipDbTests)("T-056 A6: smaller gaps (requires compose)", () => {
  useReceiveSuite();

  it("refuses a type that is given twice", async () => {
    const { port } = await server();
    const to = upload(port, await person(), { body: BODY, headers: { "Content-Type": "image/jpeg" } });
    expect(await answerOf(to)).toBe("415 bad_request");
  });

  it("asks for the sum again after one that failed", async () => {
    const { port, held } = await server();
    const real = held.pool.query.bind(held.pool) as (text: string, values?: unknown[]) => Promise<unknown>;
    let fail = true;
    Object.assign(held.pool, { query: async (text: string, values?: unknown[]) => {
      if (fail && text.includes("sum(size)")) { fail = false; throw new Error("no"); }
      return real(text, values);
    } });
    const me = await person();
    expect(await answerOf(upload(port, me, { body: BODY }))).toBe("500 internal");
    expect(await answerOf(upload(port, me, { body: BODY }))).toBe("200");
  });

  it("counts a try for a known key too", async () => {
    const tries = vi.spyOn(RateLimiter.prototype, "check");
    const { port } = await server();
    const me = await person();
    for (let n = 0; n < 2; n++) expect(await answerOf(upload(port, me, { body: BODY }))).toBe("200");
    expect(tries.mock.calls.filter(([rule]) => rule === "uploads")).toHaveLength(2);
  });

  it("counts an upload in the minute, and as no question and no download", async () => {
    const { port, redisPrefix } = await server();
    const me = await person();
    expect(await answerOf(upload(port, me, { body: BODY }))).toBe("200");
    const redis = new Redis(suite.config.REDIS_URL);
    onTestFinished(() => redis.disconnect());
    const key = (name: string) => `${redisPrefix}:limit:${name}:${createHash("sha256").update(me.id).digest("hex")}`;
    const ttl = await redis.ttl(key("uploads"));
    expect(ttl > 50 && ttl <= 60).toBe(true);
    expect(await redis.exists(key("fileQuestions"), key("filesStranger"), key("filesFriend"))).toBe(0);
  });

  it("closes a request refused by the stage also when its whole body has come", async () => {
    const { port } = await server();
    const to = upload(port, await person({ profile: false }), { body: BODY });
    const reply = await to.answer();
    expect([reply.status, reply.head.includes("connection: close")]).toEqual([409, true]);
    expect(await to.closed - reply.at).toBeLessThan(1_500);
  });

  it("leaves the connection to a phone whose whole body was refused by the store", async () => {
    const { port } = await server();
    const me = await person();
    const to = upload(port, me, { body: BODY });
    expect(await answerOf(to)).toBe("200");
    upload(port, me, { body: Buffer.alloc(10, 2), on: to });
    const reply = await to.answer();
    expect([reply.status, reply.head.includes("connection: close")]).toEqual([409, false]);
    upload(port, me, { body: BODY, on: to });
    expect(await answerOf(to)).toBe("200");
  });

  it("leaves no listener behind on a connection that is used again", async () => {
    const { app, port } = await server();
    let line: Socket | undefined;
    app.server.on("connection", (socket) => { line = socket; });
    const me = await person(), to = phone(port), listeners: number[] = [];
    for (let n = 0; n < 5; n++) {
      expect(await answerOf(upload(port, me, { body: BODY, on: to }))).toBe("200");
      await pause(50);
      listeners.push(line!.listenerCount("close"));
    }
    expect(listeners).toEqual(Array(5).fill(listeners[0]));
    to.leave();
  });
});

describe.skipIf(skipDbTests)("T-056 A6b: the end of a request, and a phone that leaves (requires compose)", () => {
  useReceiveSuite();
  // The server's side of the next connection.
  const lineOf = (app: Awaited<ReturnType<typeof server>>["app"]) => {
    const state = { socket: undefined as Socket | undefined };
    app.server.on("connection", (socket) => { state.socket = socket; });
    return state;
  };

  it("cuts a request whose work does not end in time, and keeps its place until the work has ended", async () => {
    const reached = gate();
    const { port, places, reach, gated } = await server({ times: { totalMs: 4_000 }, kind: { ...picture,
      use: async () => { reached.open(); await go.opened; } } });
    const go = gated();
    const started = performance.now();
    const to = upload(port, await person(), { body: BODY });
    await reach(reached.opened);
    expect(await to.closed - started).toBeLessThan(5_000);
    await pause(100);
    expect(places.taken).toBe(1);
    go.open();
    await expect.poll(() => places.taken).toBe(0);
    expect((await stored()).files).toBe(1);
  });

  it("counts its time from the stage, not from the body", async () => {
    const { app, port, held, reach } = await server({ times: { totalMs: 4_000, stageMs: 8_000 } });
    held.state.hold = /profile_set/;
    // The clock starts when the server has the request.
    let started = 0;
    app.server.prependOnceListener("request", () => { started = performance.now(); });
    const who = await person();
    const to = upload(port, who);
    await reach();
    expect(await to.closed - started).toBeLessThan(5_000);
    held.open();
  });

  it("cuts a request whose answer waits behind an answer that is not read", async () => {
    const { app, port, places } = await server({ times: { totalMs: 4_000 } });
    const line = lineOf(app);
    const to = phone(port);
    to.socket.pause();
    const who = await person();
    to.socket.cork();
    to.write("GET /test/big HTTP/1.1\r\nhost: x\r\n\r\n");
    upload(port, who, { body: BODY, on: to });
    to.socket.uncork();
    await expect.poll(async () => (await stored()).files, SIGNED).toBe(1);
    await expect.poll(() => line.socket!.destroyed, SIGNED).toBe(true);
    expect(places.taken).toBe(0);
    to.leave();
  });

  it("leaves a connection alone once its request is answered", async () => {
    const { port } = await server({ times: { totalMs: 4_000 } });
    const to = upload(port, await person(), { body: BODY });
    expect(await answerOf(to)).toBe("200");
    await pause(4_300);
    expect(to.socket.closed).toBe(false);
  });

  it("takes a head that comes late: the speed is counted on the body", async () => {
    const { port } = await server({ times: FAST });
    let bytes: Buffer = Buffer.alloc(0);
    upload(port, await person(), { body: BODY, on: { write: (data: Buffer) => { bytes = data; } } as Phone });
    const to = phone(port);
    to.write(bytes.subarray(0, 40));
    await pause(700);
    to.write(bytes.subarray(40));
    expect(await answerOf(to)).toBe("200");
  });

  it.each(["before the sign-in", "while the stage waits for a connection"])(
    "takes no place for a phone that left %s", async (when) => {
      const { port, places, preAuth, files, occupy } = await server({ filesMax: 1 });
      const pool = when === "before the sign-in" ? preAuth : files;
      const busy = await occupy(pool, pool === preAuth ? 2 : 1);
      const to = upload(port, await person(), { body: BODY });
      await expect.poll(() => pool.waitingCount, SIGNED).toBe(1);
      to.leave();
      await pause(100);
      busy.forEach((release) => release());
      await pause(400);
      expect([places.taken, (await stored()).files]).toEqual([0, 0]);
    });

  it("holds no place for a phone that left after its answer", async () => {
    const { port, places } = await server();
    const to = upload(port, await person(), { body: BODY });
    expect(await answerOf(to)).toBe("200");
    to.leave();
    await pause(100);
    expect(places.taken).toBe(0);
  });
});
