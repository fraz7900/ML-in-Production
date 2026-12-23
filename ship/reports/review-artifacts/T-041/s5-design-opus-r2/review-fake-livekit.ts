// REVIEW: a LiveKit RoomService over HTTP whose every answer takes `delayMs`. The server's real client (liveKitMedia) talks to it.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

export async function fakeLiveKit(delay: { ms: number }) {
  const rooms = new Map<string, { sid: string; metadata: string }>();
  const requests: Array<{ at: number; method: string }> = [];
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (part: Buffer) => { text += part.toString(); });
    request.on("end", () => { void (async () => {
      const method = request.url!.split("/").at(-1)!;
      const body = JSON.parse(text) as { names?: string[]; room?: string; name?: string; metadata?: string };
      requests.push({ at: Date.now(), method });
      await sleep(delay.ms);
      let reply: object = {};
      if (method === "ListRooms") reply = { rooms: (body.names ?? []).flatMap((name) => { const r = rooms.get(name); return r ? [{ name, ...r }] : []; }) };
      if (method === "ListParticipants") reply = { participants: [] };
      if (method === "DeleteRoom") rooms.delete(body.room!);
      if (method === "CreateRoom") { const r = { sid: `RM_${Math.random().toString(36).slice(2)}${Date.now()}`, metadata: body.metadata! }; rooms.set(body.name!, r); reply = { name: body.name, ...r }; }
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(reply));
    })(); });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, rooms, requests, close: () => { server.closeAllConnections(); server.close(); } };
}
