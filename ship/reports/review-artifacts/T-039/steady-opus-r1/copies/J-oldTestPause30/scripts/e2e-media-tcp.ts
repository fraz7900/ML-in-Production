import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

import {
  CallId, CallParticipantIdentity, DisplayHandle, roomTokenResponseSchema,
} from "@yaarian/shared";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";

import type { MediaPeer } from "./e2e-media.js";

// DEVELOPMENT/PROBE ONLY: matches infra/docker-compose.yml and infra/docker-compose.phone-test.yml.
const apiKey = process.env.LIVEKIT_API_KEY ?? "devkey";
const apiSecret = process.env.LIVEKIT_API_SECRET ?? "secret"; // pragma: allowlist secret
const liveKitOrigin = process.env.E2E_LIVEKIT_ORIGIN ?? "ws://127.0.0.1:17880";
const expectedTcpPort = process.env.E2E_EXPECT_TCP_PORT ?? "17881";
const roomToken = roomTokenResponseSchema({ allowLocalDev: true });
const tokenTtlSeconds = 60;

function parseLoopbackWsOrigin(raw: string): { wsOrigin: string; httpOrigin: string } {
  const parsed = new URL(raw);
  assert.equal(parsed.protocol, "ws:", `expected ws:// loopback origin, got ${parsed.protocol}`);
  assert(
    parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "[::1]",
    `expected loopback host, got ${parsed.hostname}`,
  );
  assert.equal(parsed.username, "", "origin must not contain credentials");
  assert.equal(parsed.password, "", "origin must not contain credentials");
  assert.equal(parsed.search, "", "origin must not contain a query string");
  assert.equal(parsed.hash, "", "origin must not contain a hash");
  assert(parsed.pathname === "/" || parsed.pathname === "", "origin must not contain a path");
  return { wsOrigin: parsed.origin, httpOrigin: `http://${parsed.host}` };
}

function opaqueCallId(): CallId {
  return CallId.parse(`call_${randomBytes(12).toString("hex")}`);
}

function opaqueParticipantId(): CallParticipantIdentity {
  return CallParticipantIdentity.parse(`cp_${randomBytes(12).toString("hex")}`);
}

async function signPeer(callId: CallId, handleRaw: string, serverUrl: string): Promise<MediaPeer> {
  const identity = opaqueParticipantId();
  const name = DisplayHandle.parse(handleRaw);
  const nowSeconds = Math.floor(Date.now() / 1_000);
  const expSeconds = nowSeconds + tokenTtlSeconds;
  const token = new AccessToken(apiKey, apiSecret, { identity, name, ttl: tokenTtlSeconds });
  token.ttl = expSeconds;
  token.addGrant({
    room: callId,
    roomJoin: true,
    canSubscribe: true,
    canPublish: true,
    canPublishSources: [TrackSource.MICROPHONE],
    canPublishData: false,
    canUpdateOwnMetadata: false,
  });
  const jwt = await token.toJwt();
  const { exp } = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8")) as { exp: number };
  const access = roomToken.parse({
    token: jwt,
    serverUrl,
    expiresAt: new Date(exp * 1_000).toISOString(),
  });
  return { access, identity, name };
}

async function runTcpProbe(): Promise<void> {
  assert(/^\d+$/.test(expectedTcpPort), "E2E_EXPECT_TCP_PORT must be a numeric port");
  const port = Number(expectedTcpPort);
  assert(port >= 1 && port <= 65_535, "E2E_EXPECT_TCP_PORT must be between 1 and 65535");

  const { wsOrigin, httpOrigin } = parseLoopbackWsOrigin(liveKitOrigin);
  const roomService = new RoomServiceClient(httpOrigin, apiKey, apiSecret);
  const callId = opaqueCallId();

  await roomService.createRoom({ name: callId, emptyTimeout: 60, maxParticipants: 2 });
  try {
    const rooms = await roomService.listRooms([callId]);
    assert(rooms.some((room) => room.name === callId), `room ${callId} was not found on probe server ${httpOrigin}`);
    console.log(`ROOM_VERIFIED server=${httpOrigin} room=${callId}`);

    const peers = await Promise.all([
      signPeer(callId, "probea", wsOrigin),
      signPeer(callId, "probeb", wsOrigin),
    ]) as [MediaPeer, MediaPeer];

    const child = fork(fileURLToPath(new URL("./e2e-media.ts", import.meta.url)), {
      env: {
        TMPDIR: process.env.TMPDIR,
        E2E_LIVEKIT_ORIGIN: wsOrigin,
        E2E_EXPECT_TCP_PORT: expectedTcpPort,
      },
      execArgv: ["--import", "tsx"],
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    const closed = once(child, "close").catch(() => [null]);
    const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
    child.send({ callId, peers }, (error) => { if (error) child.kill("SIGKILL"); });
    try {
      const [code] = await closed;
      if (stdout.trim()) console.log(stdout.trim());
      if (code !== 0 && stderr.trim()) console.error(stderr.trim());
      assert(code !== 2, "generated audio did not reach both LiveKit peers over TCP");
      assert.equal(code, 0, `LiveKit TCP media verification failed (exit code ${String(code)})`);
    } finally {
      clearTimeout(timer);
    }

    const expectedToken = `tcp:127.0.0.1:${port}`;
    assert(
      stdout.includes("TCP_CHECK peer=0") && stdout.includes("TCP_CHECK peer=1"),
      "missing expected TCP_CHECK lines for both peers",
    );
    const checkLines = stdout.split(/\r?\n/).filter((line) => line.startsWith("TCP_CHECK "));
    assert.equal(checkLines.length, 2, `expected 2 TCP_CHECK lines, got ${checkLines.length}`);
    assert(checkLines.every((line) => line.includes(expectedToken)), `expected ${expectedToken} in every TCP_CHECK line`);
    console.log(`PASS two-way audio verified over TCP on port ${port} via ${wsOrigin}`);
  } finally {
    await roomService.deleteRoom(callId).catch(() => {
      console.error("WARNING failed to delete probe room during cleanup");
    });
  }
}

await runTcpProbe();
