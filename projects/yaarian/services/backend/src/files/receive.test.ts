// T-056 A6: taking a file in. No route of the server uses the receiver yet: these tests bring their own.
import { MAX_FILE_BYTES } from "@yaarian/shared";
import { describe, expect, it, vi } from "vitest";

import { person, phone, picture, server, upload, useReceiveSuite, type Sent } from "./test-receive.js";
import { gate, loose, stored, suite } from "./test-store.js";
import { RateLimiter } from "../limits.js";
import { skipDbTests } from "../test-db.js";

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
// A store of 1 MB. One line's share of it is small, so only the cases about a full store use it.
const SMALL = { FILES_MAX_TOTAL_MB: 1 };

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
  });

  it("does not start without a total, or with a kind that names no type", async () => {
    await expect(server({ config: { FILES_MAX_TOTAL_MB: undefined } })).rejects.toThrow("the total for files is wrong");
    const wrong = [[], ["JPEG"], ["image/jpeg; q=1"]].map((types) => ({ ...picture, types }));
    for (const kind of [{ ...loose, name: "trial" }, ...wrong]) {
      await expect(server({ kind })).rejects.toThrow("a kind of file is wrong");
    }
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
    const { port, held } = await server({ times: { sumMs: 300 }, config: SMALL });
    held.state.hold = /sum\(size\)/;
    // No body: only the stage can give this refusal, not the store's exact count.
    const to = upload(port, await person());
    await held.reached; // the sum of the empty store is taken, and not yet given
    await fill(1_000_000);
    await pause(400);
    held.open();
    expect(await answerOf(to)).toBe("503 files_full");
  });

  it.each(["its time is over", "the phone has left"])("asks nothing further once %s, and counts no try", async (why) => {
    const late = why === "its time is over";
    const { app, port, held } = await server({ times: late ? { stageMs: 300 } : {} });
    const gone = gate();
    app.server.on("connection", (socket) => socket.once("close", gone.open));
    const tries = vi.spyOn(RateLimiter.prototype, "check");
    held.state.hold = /profile_set/;
    const me = await person(), to = upload(port, me);
    await held.reached;
    if (late) {
      expect(await answerOf(to)).toBe("503 internal");
    } else {
      to.leave();
      await gone.opened;
    }
    held.open();
    await pause(200); // nothing outside shows that the stage has settled
    // Only this person's tries: a late one of another test is not counted here.
    expect([held.asked.length, tries.mock.calls.filter(([, subject]) => subject === me.id)]).toEqual([1, []]);
  });

  it("asks nothing further for a phone that left while the sign-in waited for a connection", async () => {
    const { app, port, places, held, preAuth } = await server();
    const gone = gate(), me = await person(), tries = vi.spyOn(RateLimiter.prototype, "check");
    app.server.on("connection", (socket) => socket.once("close", gone.open));
    const [first, second] = [await preAuth.connect(), await preAuth.connect()];
    const to = upload(port, me);
    await expect.poll(() => preAuth.waitingCount).toBe(1);
    to.leave();
    await gone.opened;
    first.release();
    // The sign-in has begun: it runs to its end and gives the connection back.
    await expect.poll(() => [preAuth.waitingCount, preAuth.idleCount]).toEqual([0, 1]);
    await pause(200);
    second.release();
    expect([held.asked.length, tries.mock.calls.filter(([, subject]) => subject === me.id), places.taken,
      preAuth.totalCount - preAuth.idleCount]).toEqual([0, [], 0, 0]);
  });

  it("says files_full once for several refusals, and not on their request lines", async () => {
    const { port, lines } = await server({ config: SMALL });
    await fill(1_000_000);
    for (let n = 0; n < 2; n++) expect(await answerOf(upload(port, await person()))).toBe("503 files_full");
    await expect.poll(() => lines.filter((line) => line.includes('"method"')).length).toBe(2);
    expect(lines.filter((line) => !line.includes('"method"'))).toEqual(['{"error":"files_full"}\n']);
    expect(lines.filter((line) => line.includes("files_full"))).toHaveLength(1);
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
    await expect.poll(() => places.taken, { interval: 10 }).toBe(1);
    await expect.poll(() => places.taken, { timeout: 1_500 }).toBe(0);
    to.leave();
  });
});
