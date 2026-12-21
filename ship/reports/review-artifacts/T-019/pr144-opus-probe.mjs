// PR #144 (T-019 slice 1g-ii) Opus round-1 probes against a live webhook-override Compose project.
// Usage (from any directory):
//   BACKEND_DIR=<worktree>/projects/yaarian/services/backend YAARIAN_WEBHOOK_STACK=<project> \
//   YAARIAN_LK_PORT=37880 YAARIAN_LK_UDP=37882 node pr144-opus-probe.mjs <probe>
// Probes:
//   active-sockets : two peers publish audio; while connected, list EVERY socket (all states, all families) owned by
//                    the LiveKit process and fail if any local address is not loopback.
//   absent-room    : show what the PR's absent-room assertion (`room.connect(...)` rejects) accepts: a join to an absent
//                    room with a valid token AND a join with a token signed by the wrong secret both reject, so the test
//                    cannot tell "auto_create is false" from "the token is bad" (F-T-019-2403 / Opus view).
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const backend = process.env.BACKEND_DIR;
const project = process.env.YAARIAN_WEBHOOK_STACK;
const port = Number(process.env.YAARIAN_LK_PORT ?? 27880);
const url = `ws://127.0.0.1:${port}`;
if (!backend || !project) throw new Error("BACKEND_DIR and YAARIAN_WEBHOOK_STACK are required");
const req = createRequire(join(backend, "package.json"));
const load = async (name) => import(pathToFileURL(req.resolve(name)).href);
const rtc = await load("@livekit/rtc-node");
const sdk = await load("livekit-server-sdk");

const token = (room, identity, secret = "secret") => { // pragma: allowlist secret
  const jwt = new sdk.AccessToken("devkey", secret, { identity, ttl: 60 });
  jwt.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true });
  return jwt.toJwt();
};
const admin = new sdk.RoomServiceClient(url, "devkey", "secret"); // pragma: allowlist secret
const name = () => `call_r144o_${Math.random().toString(36).slice(2, 10)}`;

async function allSockets() {
  const { stdout: id } = await run("docker", ["ps", "-q", "--filter", `label=com.docker.compose.project=${project}`,
    "--filter", "label=com.docker.compose.service=livekit"]);
  const { stdout } = await run("docker", ["exec", id.trim(), "sh", "-c",
    'ls -l /proc/1/fd | grep -o "socket:\\[[0-9]*\\]"; for f in tcp tcp6 udp udp6; do echo "== $f"; cat /proc/net/$f; done']);
  const [owned, ...tables] = stdout.split("== ");
  const inodes = new Set(owned.match(/\d+/g));
  return tables.flatMap((table) => {
    const [proto, ...rows] = table.split("\n");
    return rows.slice(1).map((r) => r.trim().split(/\s+/)).filter((c) => c[9] && inodes.has(c[9]))
      .map((c) => ({ proto, local: c[1], remote: c[2], state: c[3] }));
  });
}
const loopback = (hexAddrPort) => {
  const hex = hexAddrPort.split(":")[0];
  return hex.length === 8 ? hex.endsWith("7F") : hex === "00000000000000000000000001000000"
    || hex.startsWith("0000000000000000FFFF0000") && hex.endsWith("7F");
};

async function activeSockets() {
  const room = name();
  await admin.createRoom({ name: room });
  const peers = [new rtc.Room(), new rtc.Room()];
  const sources = peers.map(() => new rtc.AudioSource(48_000, 1));
  try {
    for (const [i, peer] of peers.entries()) {
      await peer.connect(url, await token(room, `peer-${i}`), { autoSubscribe: true, dynacast: false });
      const track = rtc.LocalAudioTrack.createAudioTrack("probe", sources[i]);
      await peer.localParticipant.publishTrack(track, new rtc.TrackPublishOptions({ source: rtc.TrackSource.SOURCE_MICROPHONE }));
    }
    await delay(3_000);
    const sockets = await allSockets();
    console.log(JSON.stringify({ probe: "active-sockets", count: sockets.length, sockets }, null, 1));
    const bad = sockets.filter((s) => !loopback(s.local));
    console.log(JSON.stringify({ nonLoopbackLocal: bad }));
    process.exitCode = bad.length ? 1 : 0;
  } finally {
    await Promise.allSettled(peers.map((p) => p.disconnect()));
    await admin.deleteRoom(room).catch(() => undefined);
  }
}

async function absentRoom() {
  for (const [label, secret, create] of [["absent room, valid token", "secret", false], // pragma: allowlist secret
    ["absent room, wrong-secret token", "not-the-secret", false], ["existing room, wrong-secret token", "not-the-secret", true]]) { // pragma: allowlist secret
    const room = name();
    if (create) await admin.createRoom({ name: room });
    const peer = new rtc.Room();
    let outcome;
    try { await peer.connect(url, await token(room, "absent-joiner", secret)); outcome = "connected"; }
    catch (error) { outcome = `rejected: ${String(error?.message ?? error).slice(0, 200)}`; }
    await peer.disconnect().catch(() => undefined);
    const listed = await admin.listRooms([room]);
    await admin.deleteRoom(room).catch(() => undefined);
    // The PR's test passes iff connect rejected AND listRooms([name]) is empty.
    console.log(JSON.stringify({ case: label, outcome, roomsListed: listed.length,
      prTestWouldPass: outcome.startsWith("rejected") && listed.length === 0 }));
  }
}

try {
  if (process.argv[2] === "active-sockets") await activeSockets();
  else if (process.argv[2] === "absent-room") await absentRoom();
  else throw new Error("probe: active-sockets | absent-room");
} finally {
  await rtc.dispose();
}
