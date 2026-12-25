import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { TokenVerifier } from "livekit-server-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readConfig } from "./config.js";
import { liveKitMedia, RoomCreateNotSent } from "./rooms/media.js";

// Transport tests for the LiveKit media client (no database, no LiveKit): F-T-016-8.

const open: Server[] = [];

async function listen(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const state = { hits: 0, port: 0 };
  const server = createServer((request, response) => {
    state.hits++;
    request.resume();
    handler(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  open.push(server);
  state.port = (server.address() as AddressInfo).port;
  return state;
}

async function refusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

// Records each request's Twirp method, JSON body and verified grant, and answers with `reply`.
async function recording(reply: unknown, status = 200) {
  const seen: Array<{ method: string; body: unknown; video: unknown }> = [];
  const config = readConfig({ NODE_ENV: "test", DEPLOY_ENV: "test" });
  const verifier = new TokenVerifier(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const state = await listen((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      void verifier.verify(String(request.headers.authorization).replace(/^Bearer /, "")).then((claims) => {
        seen.push({
          method: String(request.url).split("/").pop()!,
          body: JSON.parse(Buffer.concat(chunks).toString()), video: claims.video,
        });
        response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(reply));
      });
    });
  });
  return { port: state.port, seen };
}

const mediaFor = (port: number) => liveKitMedia(readConfig({
  NODE_ENV: "test", DEPLOY_ENV: "test", LIVEKIT_URL: `ws://127.0.0.1:${port}`,
}));

// Answers every request with a 200 and `body`, without a server (the reply shape is what is under test).
const stubReply = (body: unknown) => vi.stubGlobal("fetch", async () => Response.json(body));
const defaultMedia = () => liveKitMedia(readConfig({ NODE_ENV: "test", DEPLOY_ENV: "test" }));

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(open.splice(0).map((server) => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  })));
});

describe("LiveKit media transport", () => {
  it("F-T-016-8: never follows a redirect on any request", async () => {
    const target = await listen((_request, response) => { response.writeHead(200).end("{}"); });
    const origin = await listen((_request, response) => {
      response.writeHead(307, { location: `http://127.0.0.1:${target.port}/elsewhere` }).end();
    });
    const media = mediaFor(origin.port);
    await expect(media.open("call_redirect", "nonce")).rejects.not.toBeInstanceOf(RoomCreateNotSent);
    await expect(media.probe("call_redirect")).rejects.toThrow();
    await expect(media.occupied("call_redirect")).rejects.toThrow();
    await expect(media.close("call_redirect", ["identity"])).rejects.toThrow();
    expect(target.hits).toBe(0);
  });

  it("F-T-016-8: a redirect to a refusing destination is not 'not sent'", async () => {
    const refused = await refusedPort();
    const origin = await listen((_request, response) => {
      response.writeHead(307, { location: `http://127.0.0.1:${refused}/unavailable` }).end();
    });
    const failure: unknown = await mediaFor(origin.port).open("call_redirect", "nonce").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(RoomCreateNotSent);
    expect(origin.hits).toBe(1);
  });

  it("maps only a refused first connection to 'not sent' (regression guard)", async () => {
    await expect(mediaFor(await refusedPort()).open("call_refused", "nonce")).rejects.toBeInstanceOf(RoomCreateNotSent);
  });

  it.each([502, 503, 504])("keeps a CreateRoom answered with %i uncertain (regression guard)", async (status) => {
    const origin = await listen((_request, response) => { response.writeHead(status).end('{"msg":"intermediary"}'); });
    const failure: unknown = await mediaFor(origin.port).open("call_status", "nonce").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(RoomCreateNotSent);
  });

  // T-019.1a, design 4.1 and 3: the SID is part of every room reply; the new calls are least-privilege.
  it("returns the room SID from CreateRoom and from the probe", async () => {
    const room = { name: "call_a", sid: "RM_one", metadata: "room_n1" };
    const created = await recording(room);
    expect(await mediaFor(created.port).open("call_a", "room_n1")).toBe("RM_one");
    expect(created.seen[0]!.method).toBe("CreateRoom");
    const listed = await recording({ rooms: [{ name: "call_other", sid: "RM_x", metadata: "z" }, room] });
    expect(await mediaFor(listed.port).probe("call_a")).toEqual({ nonce: "room_n1", sid: "RM_one" });
  });

  it.each(["", undefined])("treats a CreateRoom reply with SID %j as uncertain, not as a created room", async (sid) => {
    const { port } = await recording({ name: "call_a", ...(sid === undefined ? {} : { sid }), metadata: "room_n1" });
    const failure: unknown = await mediaFor(port).open("call_a", "room_n1").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(RoomCreateNotSent);
  });

  it("lists rooms by name (or all rooms for an empty list) with SID and metadata, using only the list grant", async () => {
    const { port, seen } = await recording({
      rooms: [{ name: "call_a", sid: "RM_one", metadata: "n" }, { name: "call_b", sid: "RM_two" }],
    });
    const media = mediaFor(port);
    expect(await media.rooms(["call_a", "call_b"])).toEqual([
      { name: "call_a", sid: "RM_one", metadata: "n" }, { name: "call_b", sid: "RM_two", metadata: "" }]);
    await media.rooms([]);
    expect(seen.map(({ method, body }) => [method, body])).toEqual([
      ["ListRooms", { names: ["call_a", "call_b"] }], ["ListRooms", { names: [] }]]);
    expect(seen[0]!.video).toEqual({ roomList: true });
  });

  it("lists participants as identity and SID with a room-scoped admin grant, and rejects a malformed entry", async () => {
    const good = await recording({ participants: [{ identity: "cp_1", sid: "PA_1", state: 2 }, { identity: "cp_2", sid: "PA_2" }] });
    expect(await mediaFor(good.port).participants("call_a")).toEqual([
      { identity: "cp_1", sid: "PA_1" }, { identity: "cp_2", sid: "PA_2" }]);
    expect(good.seen[0]).toEqual({
      method: "ListParticipants", body: { room: "call_a" }, video: { roomAdmin: true, room: "call_a" },
    });
    const bad = await recording({ participants: [{ identity: "cp_1" }] });
    await expect(mediaFor(bad.port).participants("call_a")).rejects.toThrow();
  });

  it("removes a participant by identity with a room-scoped admin grant and resolves on any success reply", async () => {
    const { port, seen } = await recording({});
    await mediaFor(port).remove("call_a", "cp_1");
    expect(seen[0]).toEqual({
      method: "RemoveParticipant", body: { room: "call_a", identity: "cp_1" }, video: { roomAdmin: true, room: "call_a" },
    });
  });

  it.each([404, 500, 503])("never turns a %i reply into an empty list or a completed removal", async (status) => {
    const { port } = await recording({ code: "not_found", msg: "x" }, status);
    const media = mediaFor(port);
    await expect(media.rooms(["call_a"])).rejects.toThrow();
    await expect(media.participants("call_a")).rejects.toThrow();
    await expect(media.remove("call_a", "cp_1")).rejects.toThrow();
  });

  it("never follows a redirect on the new requests", async () => {
    const target = await listen((_request, response) => { response.writeHead(200).end("{}"); });
    const origin = await listen((_request, response) => {
      response.writeHead(307, { location: `http://127.0.0.1:${target.port}/elsewhere` }).end();
    });
    const media = mediaFor(origin.port);
    await expect(media.rooms(["call_a"])).rejects.toThrow();
    await expect(media.participants("call_a")).rejects.toThrow();
    await expect(media.remove("call_a", "cp_1")).rejects.toThrow();
    expect(target.hits).toBe(0);
  });

  // T-019.1a fix pass 1 (round 1 reproductions: Astra T-019.7, Opus T-019.8).
  describe("a 200 reply that is not the expected list is an error, never an empty list", () => {
    it.each([
      ["F-T-019-401 an error envelope", { code: "unavailable", msg: "upstream unavailable" }],
      ["F-T-019-458 an empty object", {}],
    ])("%s", async (_label, body) => {
      stubReply(body);
      const media = defaultMedia();
      await expect(media.rooms(["call_a"])).rejects.toThrow();
      await expect(media.participants("call_a")).rejects.toThrow();
      await expect(media.occupied("call_a")).rejects.toMatchObject({ status: 503 });
    });

    it("F-T-019-401 the other method's reply type", async () => {
      stubReply({ rooms: [{ name: "call_a", sid: "RM_one" }] });
      await expect(defaultMedia().participants("call_a")).rejects.toThrow();
      stubReply({ participants: [{ identity: "cp_1", sid: "PA_1" }] });
      await expect(defaultMedia().rooms(["call_a"])).rejects.toThrow();
    });

    // Fix pass 2 (D-046), Astra round 2: a z.object envelope strips the conflicting top-level keys, so the expected
    // empty list next to an error code, or next to both lists, would read as "none" and end an accepted call.
    describe.each([
      ["an error envelope next to the empty list", { code: "unavailable", msg: "upstream unavailable" }],
      ["both lists", { rooms: [], participants: [] }],
    ])("F-T-019-401 mixed envelope: %s", (_label, extra) => {
      it("ListRooms is an error", async () => {
        stubReply({ rooms: [], ...extra });
        await expect(defaultMedia().rooms(["call_a"])).rejects.toThrow();
      });
      it("ListParticipants is an error", async () => {
        stubReply({ participants: [], ...extra });
        await expect(defaultMedia().participants("call_a")).rejects.toThrow();
      });
      it("occupied refuses to answer (503)", async () => {
        stubReply({ participants: [], ...extra });
        await expect(defaultMedia().occupied("call_a")).rejects.toMatchObject({ status: 503 });
      });
    });

    it("still reads LiveKit v1.14.1's real empty replies as empty lists (raw-empty.out)", async () => {
      stubReply({ rooms: [] });
      expect(await defaultMedia().rooms([])).toEqual([]);
      stubReply({ participants: [] });
      expect(await defaultMedia().participants("call_a")).toEqual([]);
    });
  });

  describe("entries without a usable identity", () => {
    it("F-T-019-402 rejects an empty room name, and an empty or missing participant identity or SID", async () => {
      stubReply({ rooms: [{ name: "", sid: "RM_one" }] });
      await expect(defaultMedia().rooms(["call_a"])).rejects.toThrow();
      for (const entry of [{ identity: "", sid: "PA_1" }, { sid: "PA_1" }, { identity: "cp_1", sid: "" }, { identity: "cp_1" }]) {
        stubReply({ participants: [entry] });
        await expect(defaultMedia().participants("call_a")).rejects.toThrow();
        await expect(defaultMedia().occupied("call_a")).rejects.toMatchObject({ status: 503 });
      }
    });

    it.each(["", undefined, null, 1])("rejects SID %j for every room and participant reply", async (sid) => {
      const room = { name: "call_a", sid, metadata: "nonce" };
      stubReply(room);
      await expect(defaultMedia().open("call_a", "nonce")).rejects.not.toBeInstanceOf(RoomCreateNotSent);
      stubReply({ rooms: [room] });
      await expect(defaultMedia().probe("call_a")).rejects.toThrow();
      stubReply({ participants: [{ identity: "cp_a", sid }] });
      await expect(defaultMedia().participants("call_a")).rejects.toThrow();
    });
  });

  it("F-T-019-403 a probe cannot decide between two rooms with the same name", async () => {
    stubReply({ rooms: [{ name: "call_a", sid: "RM_old", metadata: "old" }, { name: "call_a", sid: "RM_new", metadata: "new" }] });
    await expect(defaultMedia().probe("call_a")).rejects.toThrow();
  });

  it("F-T-019-456 rooms, participants and remove give up on a server that never answers", async () => {
    const media = mediaFor((await listen(() => undefined)).port);
    const started = Date.now();
    const results = await Promise.allSettled([media.rooms(["call_a"]), media.participants("call_a"), media.remove("call_a", "cp_1")]);
    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(Date.now() - started).toBeLessThan(4_000);
  }, 10_000);

  // F-T-019-502 (Astra round 2): the shared 2 s timeout is bounded from both sides, so neither a shortened nor a
  // removed timeout passes, and it covers a body that stalls after the headers for every method.
  it("F-T-019-502 all five methods give up on a stalled body after about 2 s, not sooner and not later", async () => {
    const stalled = await listen((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.write("{");
    });
    const media = mediaFor(stalled.port);
    const started = Date.now();
    const results = await Promise.allSettled([media.rooms([]), media.participants("call_a"),
      media.remove("call_a", "cp_a"), media.open("call_a", "room_test"), media.occupied("call_a")]);
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(1_850);
    expect(elapsed).toBeLessThan(3_000);
    expect(results.map((result) => result.status)).toEqual(Array(5).fill("rejected"));
    expect(results[4]).toMatchObject({ reason: { status: 503 } });
    expect(stalled.hits).toBe(5);
  }, 10_000);

  it("F-T-019-456 rooms gives up on a reply whose body stalls after the headers", async () => {
    const stalled = await listen((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.write('{"rooms":[');
    });
    const started = Date.now();
    await expect(mediaFor(stalled.port).rooms(["call_a"])).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(4_000);
  }, 10_000);
});
