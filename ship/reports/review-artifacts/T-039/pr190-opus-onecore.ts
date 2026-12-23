// Review scratch: six children at once on one core, four rounds. Usage: onecore.ts <label> <script> <core> <port|none>
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";

const [label, script, core, port] = process.argv.slice(2) as [string, string, string, string];
const origin = "ws://127.0.0.1:17880";
const service = new RoomServiceClient("http://127.0.0.1:17880", "devkey", "secret"); // pragma: allowlist secret

async function one(): Promise<string> {
  const room = `call_${randomBytes(12).toString("hex")}`;
  await service.createRoom({ name: room, emptyTimeout: 30, maxParticipants: 2 });
  const peers = await Promise.all([0, 1].map(async (i) => {
    const token = new AccessToken("devkey", "secret", { identity: `peer${i}`, name: `peer${i}`, ttl: 60 }); // pragma: allowlist secret
    token.addGrant({ room, roomJoin: true, canSubscribe: true, canPublish: true, canPublishSources: [TrackSource.MICROPHONE] });
    return { access: { token: await token.toJwt(), serverUrl: origin, expiresAt: "" }, identity: `peer${i}`, name: `peer${i}` };
  }));
  const child = spawn("taskset", ["-c", core, process.execPath, "--import", "tsx", resolve(script)], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, E2E_LIVEKIT_ORIGIN: origin, ...(port === "none" ? {} : { E2E_EXPECT_TCP_PORT: port }) },
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  let err = "";
  child.stderr!.on("data", (c) => { err += String(c); });
  child.send({ callId: room, peers });
  const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
  const [code] = await once(child, "close");
  clearTimeout(timer);
  await service.deleteRoom(room).catch(() => undefined);
  return `exit=${code}${port === "none" ? "" : ` ${err.split("\n").filter((l) => l && !l.startsWith("Nvidia") && !l.startsWith("{"))[0] ?? ""}`}`;
}

const counts: Record<string, number> = {};
for (let round = 0; round < 4; round++) {
  for (const result of await Promise.all(Array.from({ length: 6 }, one))) counts[result] = (counts[result] ?? 0) + 1;
}
console.log(label, JSON.stringify(counts));
