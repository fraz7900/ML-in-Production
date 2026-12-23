// REVIEW: a LiveKit with rooms, whose answers take `slow.ms`. Notes every request with its start time.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export async function fakeLiveKit() {
  const rooms = new Map<string, { name: string; sid: string; metadata: string }>();
  const slow = { ms: 0 };
  const asked: Array<{ method: string; room: string; at: number }> = [];
  const server = createServer((request, response) => {
    const method = request.url!.split("/").pop()!;
    let text = "";
    request.on("data", (piece) => { text += String(piece); });
    request.on("end", () => {
      const body = JSON.parse(text || "{}") as { name?: string; metadata?: string; names?: string[]; room?: string };
      asked.push({ method, room: body.room ?? body.name ?? body.names?.[0] ?? "", at: performance.now() });
      setTimeout(() => {
        let reply: unknown = {};
        if (method === "CreateRoom") {
          const room = rooms.get(body.name!) ?? { name: body.name!, sid: `RM_${randomUUID()}`, metadata: body.metadata ?? "" };
          rooms.set(body.name!, room);
          reply = room;
        } else if (method === "ListRooms") reply = { rooms: [...rooms.values()].filter((room) => !body.names?.length || body.names.includes(room.name)) };
        else if (method === "DeleteRoom") rooms.delete(body.room!);
        else if (method === "ListParticipants") reply = { participants: [] };
        response.end(JSON.stringify(reply));
      }, slow.ms);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { rooms, slow, asked, url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => { server.closeAllConnections(); server.close(); } };
}
