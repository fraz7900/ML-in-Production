import { execFile } from "node:child_process";
import { createServer as createHttpServer, type Server } from "node:http";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import {
  AudioFrame, AudioSource, AudioStream, LocalAudioTrack, Room, TrackPublishOptions, TrackSource, dispose,
} from "@livekit/rtc-node";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { isolatedDatabase } from "./test-db.js";

// T-019.1g-ii (join-check design 5): reachability checks of the webhook Compose override against LiveKit v1.14.1.
// They run only against T-019's own Compose project (infra/docker-compose.webhook.yml), named by YAARIAN_WEBHOOK_STACK;
// the shared default stack has no webhook, so these are skipped everywhere else. Ports come from the T-021 variables.

const project = process.env.YAARIAN_WEBHOOK_STACK;
const livekitPort = Number(process.env.YAARIAN_LK_PORT ?? 27880);
const rtcUdpPort = Number(process.env.YAARIAN_LK_UDP ?? 27882);
const webhookPort = Number(process.env.YAARIAN_WEBHOOK_PORT ?? 28081);
const url = `ws://127.0.0.1:${livekitPort}`;
const run = promisify(execFile);
const SAMPLE_RATE = 48_000;
const FRAME_SAMPLES = SAMPLE_RATE / 50;

async function containerSockets(): Promise<Array<{ proto: string; address: string; port: number }>> {
  const { stdout: id } = await run("docker", ["ps", "-q", "--filter", `label=com.docker.compose.project=${project}`,
    "--filter", "label=com.docker.compose.service=livekit"]);
  const { stdout } = await run("docker", ["exec", id.trim(), "sh", "-c",
    'ls -l /proc/1/fd | grep -o "socket:\\[[0-9]*\\]"; for f in tcp tcp6 udp udp6; do echo "== $f"; cat /proc/net/$f; done']);
  const [owned, ...tables] = stdout.split("== ");
  const inodes = new Set(owned!.match(/\d+/g));
  return tables.flatMap((table) => {
    const [proto, ...rows] = table.split("\n");
    return rows.slice(1).map((row) => row.trim().split(/\s+/))
      .filter((cells) => cells[9] !== undefined && inodes.has(cells[9]!) && (proto!.startsWith("udp") || cells[3] === "0A"))
      .map((cells) => {
        const [address, port] = cells[1]!.split(":") as [string, string];
        return { proto: proto!, address, port: parseInt(port, 16) };
      });
  });
}

const isLoopback = (hex: string) => hex === "0100007F" || hex === "00000000000000000000000001000000";

function tonePresent(samples: Int16Array, frequency: number): boolean {
  let sine = 0;
  let cosine = 0;
  for (const [index, sample] of samples.entries()) {
    const phase = 2 * Math.PI * frequency * index / SAMPLE_RATE;
    sine += sample * Math.sin(phase);
    cosine += sample * Math.cos(phase);
  }
  return 2 * Math.hypot(sine, cosine) / samples.length >= 1_000;
}

async function receiveTone(room: Room, from: string, frequency: number): Promise<void> {
  const deadline = performance.now() + 10_000;
  while (performance.now() < deadline) {
    const track = [...(room.remoteParticipants.get(from)?.trackPublications.values() ?? [])].find((p) => p.track)?.track;
    if (track) {
      const reader = new AudioStream(track, { sampleRate: SAMPLE_RATE, numChannels: 1, frameSizeMs: 20 }).getReader();
      try {
        let consecutive = 0;
        while (consecutive < 6 && performance.now() < deadline) {
          const frame = await reader.read();
          if (frame.done) break;
          consecutive = tonePresent(frame.value.data, frequency) ? consecutive + 1 : 0;
        }
        if (consecutive >= 6) return;
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
    }
    await delay(50);
  }
  throw new Error("no tone received");
}

async function sendTone(source: AudioSource, frequency: number, until: () => boolean): Promise<void> {
  const data = Int16Array.from({ length: FRAME_SAMPLES },
    (_, sample) => Math.round(8_000 * Math.sin(2 * Math.PI * frequency * sample / SAMPLE_RATE)));
  const frame = new AudioFrame(data, SAMPLE_RATE, 1, FRAME_SAMPLES);
  while (!until()) { await source.captureFrame(frame); await delay(20); }
}

describe.skipIf(!project)("webhook Compose override against LiveKit v1.14.1 (YAARIAN_WEBHOOK_STACK)", () => {
  let admin: RoomServiceClient;
  const rooms: string[] = [];
  const servers: Server[] = [];
  const roomName = () => { const name = `call_t019_${Math.random().toString(36).slice(2, 12)}`; rooms.push(name); return name; };
  const token = (room: string, identity: string) => {
    const jwt = new AccessToken("devkey", "secret", { identity, ttl: 60 }); // pragma: allowlist secret
    jwt.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true });
    return jwt.toJwt();
  };

  beforeAll(() => { admin = new RoomServiceClient(url, "devkey", "secret"); }); // pragma: allowlist secret
  afterEach(async () => {
    while (servers.length) await new Promise((resolve) => servers.pop()!.close(resolve));
    for (const name of rooms.splice(0)) await admin.deleteRoom(name).catch(() => undefined);
  });
  afterAll(async () => { await dispose(); });

  it("binds every LiveKit TCP and UDP socket to loopback and refuses a non-loopback connection", async () => {
    const sockets = await containerSockets();
    expect(sockets.filter((socket) => !isLoopback(socket.address))).toEqual([]);
    expect(sockets.map(({ proto, port }) => `${proto}:${port}`).sort()).toEqual([`tcp:${livekitPort}`, `udp:${rtcUdpPort}`]);
    const outside = Object.values(networkInterfaces()).flat().find((entry) => entry?.family === "IPv4" && !entry.internal)?.address;
    if (outside === undefined) return;
    const outcome = await new Promise<string>((resolve) => {
      const socket = connect({ host: outside, port: livekitPort, timeout: 2_000 });
      socket.on("connect", () => { socket.destroy(); resolve("connected"); });
      socket.on("timeout", () => { socket.destroy(); resolve("refused"); });
      socket.on("error", () => resolve("refused"));
    });
    expect(outcome).toBe("refused");
  });

  it("refuses a join to a room that does not exist (auto_create is false)", async () => {
    const name = roomName();
    const room = new Room();
    await expect(room.connect(url, await token(name, "absent-joiner"))).rejects.toThrow();
    await room.disconnect().catch(() => undefined);
    expect(await admin.listRooms([name])).toEqual([]);
  }, 20_000);

  it("sends webhooks with the Authorization header and the application/webhook+json media type", async () => {
    const seen = new Promise<{ rawHeaders: string[]; body: string }>((resolve) => {
      const server = createHttpServer((request, response) => {
        const parts: Buffer[] = [];
        request.on("data", (part: Buffer) => parts.push(part));
        request.on("end", () => { response.writeHead(200).end(); resolve({ rawHeaders: request.rawHeaders, body: Buffer.concat(parts).toString() }); });
      }).listen(webhookPort, "127.0.0.1");
      servers.push(server);
    });
    await admin.createRoom({ name: roomName() });
    const { rawHeaders, body } = await seen;
    const named = (name: string) => rawHeaders.filter((_, index) => index % 2 === 1 && rawHeaders[index - 1]!.toLowerCase() === name);
    expect(named("authorization")).toHaveLength(1);
    expect(named("authorize")).toHaveLength(0);
    expect(named("content-type")).toEqual(["application/webhook+json"]);
    expect(JSON.parse(body)).toMatchObject({ event: "room_started" });
  }, 20_000);

  describe("the backend receiving a real signed event", () => {
    let db: Awaited<ReturnType<typeof isolatedDatabase>>;
    beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
    afterAll(async () => { await db?.close(); }, 15_000);

    it("accepts LiveKit's room_started for a room that is no call (own_calls): 204, counted, inbox row completed", async () => {
      const lines: string[] = [];
      const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL,
        LIVEKIT_URL: url, LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: String(webhookPort) });
      const app = buildApp({ config, pool: db.pool, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) });
      try {
        await app.ready();
        await admin.createRoom({ name: roomName() });
        for (let attempt = 0; attempt < 100 && !lines.some((line) => line.includes('"livekit_event_ignored"')); attempt += 1) await delay(100);
        expect(lines.filter((line) => line.includes('"livekit_event_ignored"')).length).toBeGreaterThan(0);
        expect(lines.some((line) => line.includes("livekit_event_malformed"))).toBe(false);
        const { rows } = await db.pool.query("SELECT kind, state FROM livekit_inbox");
        expect(rows).toEqual([{ kind: "room_started", state: "done" }]);
      } finally {
        await app.close();
      }
    }, 30_000);
  });

  it("carries two-way audio between two participants over loopback", async () => {
    const name = roomName();
    await admin.createRoom({ name });
    const peers = [{ id: "peer-a", tone: 400, room: new Room() }, { id: "peer-b", tone: 700, room: new Room() }] as const;
    const sources = peers.map(() => new AudioSource(SAMPLE_RATE, 1));
    const tracks = sources.map((source) => LocalAudioTrack.createAudioTrack("t019", source));
    let done = false;
    try {
      for (const [index, peer] of peers.entries()) {
        await peer.room.connect(url, await token(name, peer.id), { autoSubscribe: true, dynacast: false });
        await peer.room.localParticipant!.publishTrack(tracks[index]!, new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }));
      }
      const senders = peers.map((peer, index) => sendTone(sources[index]!, peer.tone, () => done));
      await Promise.all([receiveTone(peers[0].room, "peer-b", 700), receiveTone(peers[1].room, "peer-a", 400)]);
      done = true;
      await Promise.all(senders);
    } finally {
      done = true;
      await Promise.allSettled(peers.map((peer) => peer.room.disconnect()));
      await Promise.allSettled(tracks.map((track) => track.close()));
    }
  }, 40_000);
});
