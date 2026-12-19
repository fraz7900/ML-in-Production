import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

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
});
