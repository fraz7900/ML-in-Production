import { execFile } from "node:child_process";
import { createSocket } from "node:dgram";
import { createServer as createHttpServer, type Server } from "node:http";
import { connect, createServer as createTcpServer } from "node:net";
import { networkInterfaces } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import {
  AudioFrame, AudioSource, AudioStream, LocalAudioTrack, Room, TrackPublishOptions, TrackSource, dispose,
} from "@livekit/rtc-node";
import type { FastifyInstance } from "fastify";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { Delivery } from "./delivery.js";
import type { RateLimiter } from "./limits.js";
import { joinChecker } from "./rooms/join-check.js";
import { liveKitMedia } from "./rooms/media.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import type { Services } from "./services.js";
import { isolatedDatabase } from "./test-db.js";
import { containerProblems, nonLoopbackSockets, parseOwnedSockets, stackFromEnv, type OwnedSocket } from "./webhook-stack-env.js";

// T-019.1g-ii (join-check design 5): reachability checks of the webhook Compose override against LiveKit v1.14.1.
// They run only against T-019's own Compose project (infra/docker-compose.webhook.yml), named by YAARIAN_WEBHOOK_STACK
// with the T-021 port variables. Only a completely unset YAARIAN_WEBHOOK_STACK skips them; a set but empty or
// incomplete setting, or a missing or mismatched container, fails before any LiveKit operation (F-T-019-2405, 2407).

const stack = stackFromEnv(process.env);
const run = promisify(execFile);
const SAMPLE_RATE = 48_000;
const FRAME_SAMPLES = SAMPLE_RATE / 50;
const DEV_KEY = "devkey"; // pragma: allowlist secret
const DEV_SECRET = "secret"; // pragma: allowlist secret
const PROBE_TIMEOUT_MS = 2_000;
const RECEIVED_TONE_FRAMES = 6;

async function dockerLines(args: string[]): Promise<string[]> {
  return (await run("docker", args)).stdout.split("\n").map((line) => line.trim()).filter(Boolean);
}

// Exactly one LiveKit container of the named project, checked against the override's merged config.
async function dedicatedContainer(found: NonNullable<typeof stack>): Promise<string> {
  const ids = await dockerLines(["ps", "-q", "--filter", `label=com.docker.compose.project=${found.project}`,
    "--filter", "label=com.docker.compose.service=livekit"]);
  if (ids.length !== 1) throw new Error(`webhook_stack_container_count:${ids.length}`);
  const [inspected] = JSON.parse((await run("docker", ["inspect", ids[0]!])).stdout) as unknown[];
  const problems = containerProblems(inspected, found);
  if (problems.length > 0) throw new Error(`webhook_stack_container_invalid:${problems.join(",")}`);
  return ids[0]!;
}

async function containerSockets(container: string): Promise<OwnedSocket[]> {
  const { stdout } = await run("docker", ["exec", container, "sh", "-c",
    'ls -l /proc/1/fd | grep -o "socket:\\[[0-9]*\\]"; for f in tcp tcp6 udp udp6; do echo "== $f"; cat /proc/net/$f; done']);
  return parseOwnedSockets(stdout);
}

// The host's own non-loopback IPv4 address. A probe without one is inconclusive, which fails (F-T-019-2402).
function outsideAddress(): string {
  const address = Object.values(networkInterfaces()).flat().find((entry) => entry?.family === "IPv4" && !entry.internal)?.address;
  if (address === undefined) throw new Error("probe_no_non_loopback_address");
  return address;
}

const probeTcp = (host: string, port: number) => new Promise<string>((resolve) => {
  const socket = connect({ host, port });
  const timer = setTimeout(() => { socket.destroy(); resolve("timeout"); }, PROBE_TIMEOUT_MS);
  socket.on("connect", () => { clearTimeout(timer); socket.destroy(); resolve("connected"); });
  socket.on("error", (error: NodeJS.ErrnoException) => { clearTimeout(timer); resolve(error.code ?? "error"); });
});

// A connected UDP socket reports a closed port (ICMP port unreachable) as ECONNREFUSED on a later send.
async function probeUdp(host: string, port: number): Promise<string> {
  const socket = createSocket("udp4");
  try {
    const outcome = new Promise<string>((resolve) => {
      socket.on("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? "error"));
      setTimeout(() => resolve("silent"), PROBE_TIMEOUT_MS);
    });
    await new Promise<void>((resolve, reject) => { socket.once("error", reject); socket.connect(port, host, resolve); }).catch(() => undefined);
    for (let attempt = 0; attempt < 3; attempt += 1) { try { socket.send(Buffer.from("probe")); } catch { break; } await delay(100); }
    return await outcome;
  } finally {
    socket.close();
  }
}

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
        while (consecutive < RECEIVED_TONE_FRAMES && performance.now() < deadline) {
          const frame = await reader.read();
          if (frame.done) break;
          consecutive = tonePresent(frame.value.data, frequency) ? consecutive + 1 : 0;
        }
        if (consecutive >= RECEIVED_TONE_FRAMES) return;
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

async function waitFor<T>(find: () => T | undefined | Promise<T | undefined>, what: string, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = await find();
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await delay(100);
  }
}

describe.skipIf(!stack)("webhook Compose override against LiveKit v1.14.1 (YAARIAN_WEBHOOK_STACK)", () => {
  const { project, livekitPort, rtcUdpPort, webhookPort } = stack ?? { project: "", livekitPort: 0, rtcUdpPort: 0, webhookPort: 0 };
  const httpUrl = `http://127.0.0.1:${livekitPort}`;
  const url = `ws://127.0.0.1:${livekitPort}`;
  let container: string;
  let admin: RoomServiceClient;
  const rooms: string[] = [];
  const servers: Server[] = [];
  const roomName = () => { const name = `call_t019_${Math.random().toString(36).slice(2, 12)}`; rooms.push(name); return name; };
  const token = (room: string, identity: string) => {
    const jwt = new AccessToken(DEV_KEY, DEV_SECRET, { identity, ttl: 60 });
    jwt.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true });
    return jwt.toJwt();
  };
  const expectLoopbackOnly = async () => {
    const sockets = await containerSockets(container);
    expect(nonLoopbackSockets(sockets)).toEqual([]);
    const listeners = sockets.filter((socket) => socket.proto === "udp" || socket.state === "0A");
    expect(listeners.map(({ proto, local }) => `${proto}:${local.port}`).sort()).toEqual([`tcp:${livekitPort}`, `udp:${rtcUdpPort}`]);
  };

  // No client operation runs before the dedicated container is verified (F-T-019-2405).
  beforeAll(async () => {
    container = await dedicatedContainer(stack!);
    admin = new RoomServiceClient(httpUrl, DEV_KEY, DEV_SECRET);
  }, 30_000);
  afterEach(async () => {
    while (servers.length) await new Promise((resolve) => servers.pop()!.close(resolve));
    for (const name of rooms.splice(0)) await admin.deleteRoom(name).catch(() => undefined);
  });
  afterAll(async () => { await dispose(); });

  it("names the dedicated project, not the shared one", () => {
    expect(project).toMatch(/^yaarian-t019-/);
  });

  it("binds every LiveKit TCP and UDP socket to loopback, and the non-loopback address refuses signaling and RTC", async () => {
    await expectLoopbackOnly();
    const outside = outsideAddress();
    expect(await probeTcp(outside, livekitPort)).toBe("ECONNREFUSED");
    expect(await probeUdp(outside, rtcUdpPort)).toBe("ECONNREFUSED");
  });

  it("detects a reachable port: the probes see a wildcard TCP listener and a silent wildcard UDP socket (control)", async () => {
    const outside = outsideAddress();
    const tcp = createTcpServer();
    await new Promise<void>((resolve) => tcp.listen(0, "0.0.0.0", resolve));
    const udp = createSocket("udp4");
    await new Promise<void>((resolve) => udp.bind(0, "0.0.0.0", resolve));
    try {
      expect(await probeTcp(outside, (tcp.address() as { port: number }).port)).toBe("connected");
      expect(await probeUdp(outside, udp.address().port)).toBe("silent");
    } finally {
      udp.close();
      await new Promise((resolve) => tcp.close(resolve));
    }
  });

  it("refuses a join to a room that does not exist (auto_create is false), with a matching accepted join", async () => {
    const absent = roomName();
    const refused = await fetch(`${httpUrl}/rtc/validate?access_token=${await token(absent, "absent-joiner")}`);
    expect({ status: refused.status, text: await refused.text() }).toEqual({ status: 404, text: "requested room does not exist" });
    const room = new Room();
    await expect(room.connect(url, await token(absent, "absent-joiner"))).rejects.toThrow();
    await room.disconnect().catch(() => undefined);
    expect(await admin.listRooms([absent])).toEqual([]);
    const present = roomName();
    await admin.createRoom({ name: present });
    const accepted = await fetch(`${httpUrl}/rtc/validate?access_token=${await token(present, "present-joiner")}`);
    expect({ status: accepted.status, text: await accepted.text() }).toEqual({ status: 200, text: "success" });
  }, 20_000);

  it("sends webhooks with the Authorization header and the application/webhook+json media type", async () => {
    const received: Array<{ rawHeaders: string[]; body: string }> = [];
    servers.push(createHttpServer((request, response) => {
      const parts: Buffer[] = [];
      request.on("data", (part: Buffer) => parts.push(part));
      request.on("end", () => { response.writeHead(200).end(); received.push({ rawHeaders: request.rawHeaders, body: Buffer.concat(parts).toString() }); });
    }).listen(webhookPort, "127.0.0.1"));
    const name = roomName();
    await admin.createRoom({ name });
    // Stale retries of earlier rooms can arrive first: look at the delivery for this room, and check every delivery.
    const ours = await waitFor(() => received.find(({ body }) => body.includes(`"${name}"`) && body.includes('"room_started"')), "room_started");
    const named = (headers: string[], header: string) => headers.filter((_, index) => index % 2 === 1 && headers[index - 1]!.toLowerCase() === header);
    for (const { rawHeaders } of [...received]) {
      expect(named(rawHeaders, "authorization")).toHaveLength(1);
      expect(named(rawHeaders, "authorize")).toHaveLength(0);
      expect(named(rawHeaders, "content-type")).toEqual(["application/webhook+json"]);
    }
    expect(JSON.parse(ours.body)).toMatchObject({ event: "room_started", room: { name } });
  }, 30_000);

  describe("the backend receiving a real signed event", () => {
    let db: Awaited<ReturnType<typeof isolatedDatabase>>;
    beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
    afterAll(async () => { await db?.close(); }, 15_000);

    it("answers LiveKit's room_started for a room that is no call (own_calls) with 204 and completes its inbox row", async () => {
      const lines: string[] = [];
      const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL, LIVEKIT_URL: url });
      const services: Services = { pool: db.pool, config, delivery: new Delivery(undefined), rate: {} as RateLimiter,
        media: liveKitMedia(config), warnRoomCleanup: () => undefined };
      // The production webhook app, with a tap that records only the event, its room and the status we answered.
      const listener: FastifyInstance = buildWebhookApp({ pool: db.pool, config, log: (line) => lines.push(line), ...joinChecker(services) });
      const events = new WeakMap<object, { event: string; id: string; room: string }>();
      const answered: Array<{ event: string; id: string; room: string; status: number }> = [];
      listener.addHook("preHandler", async (request) => {
        const sent = JSON.parse((request.body as Buffer).toString()) as { event?: string; id?: string; room?: { name?: string } };
        events.set(request, { event: sent.event ?? "", id: sent.id ?? "", room: sent.room?.name ?? "" });
      });
      listener.addHook("onResponse", async (request, reply) => {
        const sent = events.get(request);
        if (sent) answered.push({ ...sent, status: reply.statusCode });
      });
      await listener.listen({ host: "127.0.0.1", port: webhookPort });
      try {
        const name = roomName();
        await admin.createRoom({ name });
        const ours = await waitFor(() => answered.find((entry) => entry.room === name && entry.event === "room_started"), "our room_started");
        expect(ours.status).toBe(204);
        const row = await waitFor(async () => (await db.pool.query<{ kind: string; state: string }>(
          "SELECT kind, state FROM livekit_inbox WHERE event_id = $1 AND state = 'done'", [ours.id])).rows[0], "our completed inbox row");
        expect(row).toEqual({ kind: "room_started", state: "done" });
        expect(lines.some((line) => line.includes('"livekit_event_ignored"'))).toBe(true);
        expect(lines.some((line) => line.includes("livekit_event_malformed"))).toBe(false);
      } finally {
        await listener.close();
      }
    }, 40_000);
  });

  it("carries two-way audio between two participants over loopback, with every socket still on loopback", async () => {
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
      // F-T-019-2424: sockets created per session (ICE, TCP fallback) exist now; both peers are connected and audio flows.
      await expectLoopbackOnly();
      expect((await containerSockets(container)).some((socket) => socket.state === "01")).toBe(true);
      done = true;
      await Promise.all(senders);
    } finally {
      done = true;
      await Promise.allSettled(peers.map((peer) => peer.room.disconnect()));
      await Promise.allSettled(tracks.map((track) => track.close()));
    }
  }, 40_000);
});
