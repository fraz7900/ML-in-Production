// Review probe: what does LiveKit v1.14.1 put in an empty ListRooms / ListParticipants JSON reply?
import { randomUUID } from "node:crypto";

import { RoomServiceClient } from "livekit-server-sdk";

import { readConfig } from "./config.js";

const config = readConfig();
const signer = new RoomServiceClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
const origin = config.LIVEKIT_URL.replace(/^ws/, "http");

async function raw(method: string, grant: Parameters<typeof signer.authHeader>[0], body: object) {
  const response = await fetch(`${origin}/twirp/livekit.RoomService/${method}`, {
    method: "POST", redirect: "manual", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...await signer.authHeader(grant) },
  });
  return `${method} ${response.status} ${await response.text()}`;
}

const name = `call_review_${randomUUID()}`;
process.stdout.write(`${await raw("ListRooms", { roomList: true }, { names: [`${name}_absent`] })}\n`);
await raw("CreateRoom", { roomCreate: true }, { name, emptyTimeout: 10, maxParticipants: 2, metadata: "m" });
process.stdout.write(`${await raw("ListParticipants", { roomAdmin: true, room: name }, { room: name })}\n`);
process.stdout.write(`${await raw("RemoveParticipant", { roomAdmin: true, room: name }, { room: name, identity: "cp_nobody" })}\n`);
await raw("DeleteRoom", { roomCreate: true }, { room: name });
process.stdout.write(`after delete: ${await raw("ListParticipants", { roomAdmin: true, room: name }, { room: name })}\n`);
const never = `call_review_never_${randomUUID()}`;
process.stdout.write(`never created: ${await raw("ListParticipants", { roomAdmin: true, room: never }, { room: never })}\n`);
process.stdout.write(`never created: ${await raw("RemoveParticipant", { roomAdmin: true, room: never }, { room: never, identity: "cp_x" })}\n`);
