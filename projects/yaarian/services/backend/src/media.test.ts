import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { TokenVerifier } from "livekit-server-sdk";
import { afterEach, describe, expect, it } from "vitest";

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

afterEach(async () => {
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
    expect(good.seen[0]).toMatchObject({
      method: "ListParticipants", body: { room: "call_a" }, video: { roomAdmin: true, room: "call_a" },
    });
    const bad = await recording({ participants: [{ identity: "cp_1" }] });
    await expect(mediaFor(bad.port).participants("call_a")).rejects.toThrow();
  });

  it("removes a participant by identity with a room-scoped admin grant and resolves on any success reply", async () => {
    const { port, seen } = await recording({});
    await mediaFor(port).remove("call_a", "cp_1");
    expect(seen[0]).toMatchObject({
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
});
