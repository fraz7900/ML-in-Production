import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { TokenVerifier } from "livekit-server-sdk";
import { expect, it, vi } from "vitest";
import { readConfig } from "./config.js";
import { liveKitMedia } from "./rooms/media.js";

it("observes the real empty-list envelopes", async () => {
  const media = liveKitMedia(readConfig());
  const room = "call_review_" + randomUUID();
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
    const r = await realFetch(...args);
    if (String(args[0]).includes("/List")) {
      const body = await r.clone().json() as Record<string, unknown[]>;
      expect(body).toEqual(String(args[0]).endsWith("ListRooms") ? { rooms: [] } : { participants: [] });
    }
    return r;
  });
  try {
    expect(await media.rooms([room])).toEqual([]);
    await media.open(room, "room_test");
    expect(await media.participants(room)).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
    await media.close(room, []);
  }
});
it("bounds stalled response bodies and grants exactly one capability per call", async () => {
  const auth: string[] = [];
  const server = createServer((req, res) => {
    req.resume();
    auth.push(String(req.headers.authorization).slice(7));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write("{");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const config = readConfig({ NODE_ENV: "test", DEPLOY_ENV: "test",
      LIVEKIT_URL: "ws://127.0.0.1:" + (server.address() as AddressInfo).port });
    const verifier = new TokenVerifier(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
    const media = liveKitMedia(config);
    const start = Date.now();
    const results = await Promise.allSettled([media.rooms([]), media.participants("call_a"),
      media.remove("call_a","cp_a"), media.open("call_a","room_test"), media.occupied("call_a")]);
    expect(Date.now() - start).toBeGreaterThanOrEqual(1850);
    expect(Date.now() - start).toBeLessThan(3000);
    expect(results.map(r => r.status)).toEqual(Array(5).fill("rejected"));
    expect(results[4]).toMatchObject({ reason: { status: 503 } });
    const videos = await Promise.all(auth.map(async token => (await verifier.verify(token)).video));
    expect(videos).toHaveLength(5);
    expect(videos.filter(v => v?.roomAdmin)).toEqual(Array(3).fill({ roomAdmin: true, room: "call_a" }));
    expect(videos).toContainEqual({ roomList: true });
    expect(videos).toContainEqual({ roomCreate: true });
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
