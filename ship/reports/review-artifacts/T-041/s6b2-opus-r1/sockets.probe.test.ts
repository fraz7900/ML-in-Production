// Points 3 and 4: every frame that real sockets get, for each ending, with the length of the request kept in.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { RateLimiter } from "@src/limits.js";
import { isolatedDatabase } from "@src/test-db.js";
import type { Person } from "@src/test-call-ends.js";

import { act, persons, server, sleep, socket, stored, type Frame, type Server, type Suite } from "./kit.js";

describe("frames", () => {
  let suite: Suite;
  let on: Server;
  let port: number;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    on = server(suite, "sockets");
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    await on.app.listen({ port: 0, host: "127.0.0.1" });
    port = (on.app.server.address() as { port: number }).port;
  });
  afterAll(async () => { await on?.close(); await suite?.close(); vi.restoreAllMocks(); });

  const plain = (frames: Frame[]) => frames.map((frame) => frame.request
    ? `${frame.type}:${frame.request.status}:${Date.parse(frame.request.expiresAt) - Date.parse(frame.request.createdAt)}` : frame.type);
  async function endings(held: boolean, run: (a: Person, b: Person, id: string) => PromiseLike<{ statusCode: number }>) {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!, { held });
    const [sa, sb] = [await socket(port, a!), await socket(port, b!)];
    const reply = await run(a!, b!, id);
    await sleep(300);
    const seen = { status: reply.statusCode, a: plain(sa.frames), b: plain(sb.frames), aClosed: sa.closed, bClosed: sb.closed,
      raw: JSON.stringify(sb.frames).includes(id) };
    // What A reads afterwards, whole, with the length instead of the times.
    const read = await on.people.send("GET", `/v1/talk-requests/${id}`, a!);
    const body = read.json<{ status?: string; createdAt?: string; expiresAt?: string }>();
    sa.close(); sb.close();
    return { ...seen, read: [read.statusCode, body.status, body.createdAt ? Date.parse(body.expiresAt!) - Date.parse(body.createdAt) : null] };
  }
  const closing = async (who: Person) => (await on.people.closing(who))();

  it("the same for the asker; nothing of a held one for the person asked; nothing for a closed account", async () => {
    const all = {
      notNow: await endings(false, (_, b, id) => act(on, b, id, "decline")),
      blockByAsked: await endings(false, (a, b) => on.people.block(b, a)),
      closingOfAsked: await endings(false, (_, b) => closing(b)),
      blockByAsker: await endings(false, (a, b) => on.people.block(a, b)),
      heldBlockByAsked: await endings(true, (a, b) => on.people.block(b, a)),
      heldClosingOfAsked: await endings(true, (_, b) => closing(b)),
      heldBlockByAsker: await endings(true, (a, b) => on.people.block(a, b)),
      closingOfAsker: await endings(false, (a) => closing(a)),
      heldClosingOfAsker: await endings(true, (a) => closing(a)),
    };
    for (const [name, seen] of Object.entries(all)) console.log(name.padEnd(20), JSON.stringify(seen));
    const forAsker = ({ a, read, aClosed }: typeof all.notNow) => ({ a, read, aClosed });
    for (const name of ["blockByAsked", "closingOfAsked", "heldBlockByAsked", "heldClosingOfAsked"] as const) {
      expect(forAsker(all[name])).toEqual(forAsker(all.notNow));
    }
    for (const name of ["heldBlockByAsked", "heldClosingOfAsked", "heldBlockByAsker", "heldClosingOfAsker"] as const) expect(all[name].raw).toBe(false);
    expect(all.heldBlockByAsker.b).toEqual([]);
    expect(all.heldClosingOfAsker.b).toEqual([]);
    expect(all.heldBlockByAsked.b).toEqual(["block.applied"]);
    expect(all.closingOfAsked.b).toEqual([]);
    expect(all.closingOfAsker.a).toEqual([]);
    expect(all.closingOfAsker.b).toEqual(["talk.request.updated:closed:60000"]);
  });
});
