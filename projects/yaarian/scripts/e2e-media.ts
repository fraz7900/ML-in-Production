import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import {
  AudioFrame, AudioSource, AudioStream, LocalAudioTrack, Room, TrackKind, TrackPublishOptions, TrackSource,
  dispose, type Track,
} from "@livekit/rtc-node";
import type { CallId, RoomTokenResponse } from "@yaarian/shared";

export interface MediaPeer {
  access: RoomTokenResponse;
  identity: string;
  name: string;
}

type RoomRtcStats = Awaited<ReturnType<Room["getRtcStats"]>>;
type RtcStatsList = RoomRtcStats["publisherStats"];

interface CheckedSide {
  side: "publisher" | "subscriber";
  transport: "tcp";
  remoteAddress: string;
  remotePort: number;
  bytesSent: bigint;
  bytesReceived: bigint;
  audioPacketsSent: bigint;
  audioPacketsReceived: bigint;
}

const liveKitOrigin = process.env.E2E_LIVEKIT_ORIGIN ?? "ws://localhost:7880";
const expectedTcpPort = parseExpectedTcpPort(process.env.E2E_EXPECT_TCP_PORT);
const sampleRate = 48_000;
const frameSamples = sampleRate / 50;
const tones = [400, 700] as const;
const audioFailure = "generated audio did not reach both LiveKit peers";

function parseExpectedTcpPort(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === "") return undefined;
  assert(/^\d+$/.test(raw), "E2E_EXPECT_TCP_PORT must be a numeric port");
  const port = Number(raw);
  assert(port >= 1 && port <= 65_535, "E2E_EXPECT_TCP_PORT must be between 1 and 65535");
  return port;
}

function isLoopbackAddress(address: string | undefined): address is string {
  if (address === undefined) return false;
  if (address === "::1" || address === "[::1]") return true;
  return /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(address);
}

function hasCandidatePairs(stats: RtcStatsList): boolean {
  return stats.some((entry) => entry.stats.case === "candidatePair" || entry.stats.case === "transport");
}

function checkActiveSide(
  stats: RtcStatsList,
  expectedPort: number,
  peerLabel: string,
  side: "publisher" | "subscriber",
): CheckedSide {
  const label = `${peerLabel} ${side}`;
  const localCandidates = new Map<string, { protocol: string | undefined; port: number | undefined }>();
  const remoteCandidates = new Map<string, {
    protocol: string | undefined;
    port: number | undefined;
    address: string | undefined;
  }>();
  const allPairs: Array<{
    id: string | undefined;
    nominated: boolean;
    localId: string | undefined;
    remoteId: string | undefined;
    bytesSent: bigint;
    bytesReceived: bigint;
  }> = [];
  const selectedIds = new Set<string>();
  let audioPacketsSent = 0n;
  let audioPacketsReceived = 0n;

  for (const entry of stats) {
    if (entry.stats.case === "localCandidate" && entry.stats.value.rtc?.id) {
      localCandidates.set(entry.stats.value.rtc.id, {
        protocol: entry.stats.value.candidate?.protocol,
        port: entry.stats.value.candidate?.port,
      });
    } else if (entry.stats.case === "remoteCandidate" && entry.stats.value.rtc?.id) {
      remoteCandidates.set(entry.stats.value.rtc.id, {
        protocol: entry.stats.value.candidate?.protocol,
        port: entry.stats.value.candidate?.port,
        address: entry.stats.value.candidate?.address,
      });
    } else if (entry.stats.case === "transport") {
      const transport = entry.stats.value.transport;
      if (transport?.selectedCandidatePairId) selectedIds.add(transport.selectedCandidatePairId);
    } else if (entry.stats.case === "candidatePair") {
      const cp = entry.stats.value.candidatePair;
      allPairs.push({
        id: entry.stats.value.rtc?.id,
        nominated: Boolean(cp?.nominated),
        localId: cp?.localCandidateId,
        remoteId: cp?.remoteCandidateId,
        bytesSent: cp?.bytesSent ?? 0n,
        bytesReceived: cp?.bytesReceived ?? 0n,
      });
    } else if (entry.stats.case === "inboundRtp" && entry.stats.value.stream?.kind === "audio") {
      audioPacketsReceived += entry.stats.value.received?.packetsReceived ?? 0n;
    } else if (entry.stats.case === "outboundRtp" && entry.stats.value.stream?.kind === "audio") {
      audioPacketsSent += entry.stats.value.sent?.packetsSent ?? 0n;
    }
  }

  // Every pair that is nominated, selected, or has carried bytes must be TCP, loopback, and on the expected port.
  const activePairs = allPairs.filter((pair) =>
    pair.nominated || (pair.id !== undefined && selectedIds.has(pair.id)) || pair.bytesSent > 0n || pair.bytesReceived > 0n);
  assert(activePairs.length > 0, `${label}: no nominated, selected, or traffic-carrying ICE candidate pair found in RTC stats`);

  let remoteAddress: string | undefined;
  let bytesSent = 0n;
  let bytesReceived = 0n;
  for (const pair of activePairs) {
    const remote = pair.remoteId ? remoteCandidates.get(pair.remoteId) : undefined;
    const local = pair.localId ? localCandidates.get(pair.localId) : undefined;
    assert(remote, `${label}: checked candidate pair is missing remote candidate stats`);
    const remoteProtocol = remote.protocol?.toLowerCase();
    const localProtocol = local?.protocol?.toLowerCase();
    assert.equal(remoteProtocol, "tcp", `${label}: expected remote transport tcp, got ${String(remoteProtocol)}`);
    assert.equal(remote.port, expectedPort, `${label}: expected remote port ${expectedPort}, got ${String(remote.port)}`);
    assert(isLoopbackAddress(remote.address), `${label}: expected loopback remote address`);
    if (local !== undefined) {
      assert.equal(localProtocol, "tcp", `${label}: expected local transport tcp, got ${String(localProtocol)}`);
    }
    remoteAddress = remote.address;
    bytesSent += pair.bytesSent;
    bytesReceived += pair.bytesReceived;
  }

  assert(remoteAddress !== undefined, `${label}: missing validated remote address`);
  return {
    side,
    transport: "tcp",
    remoteAddress,
    remotePort: expectedPort,
    bytesSent,
    bytesReceived,
    audioPacketsSent,
    audioPacketsReceived,
  };
}

export function inspectTcpTransport(
  stats: Pick<RoomRtcStats, "publisherStats" | "subscriberStats">,
  expectedPort: number,
  peerLabel: string,
): { sides: CheckedSide[]; emptySides: Array<"publisher" | "subscriber"> } {
  const sides: CheckedSide[] = [];
  const emptySides: Array<"publisher" | "subscriber"> = [];
  for (const [side, list] of [
    ["publisher", stats.publisherStats],
    ["subscriber", stats.subscriberStats],
  ] as const) {
    if (hasCandidatePairs(list)) {
      sides.push(checkActiveSide(list, expectedPort, peerLabel, side));
    } else {
      emptySides.push(side);
    }
  }
  assert(sides.length > 0, `${peerLabel}: no active ICE transport in publisher or subscriber stats`);
  return { sides, emptySides };
}

export function assertTcpTransportStable(
  before: Pick<RoomRtcStats, "publisherStats" | "subscriberStats">,
  after: Pick<RoomRtcStats, "publisherStats" | "subscriberStats">,
  expectedPort: number,
  peerLabel: string,
): string {
  const initial = inspectTcpTransport(before, expectedPort, peerLabel);
  const final = inspectTcpTransport(after, expectedPort, peerLabel);
  const initialBySide = new Map(initial.sides.map((s) => [s.side, s]));
  const finalBySide = new Map(final.sides.map((s) => [s.side, s]));

  assert.equal(final.sides.length, initial.sides.length, `${peerLabel}: active ICE transport side count changed during audio`);
  let beforeSent = 0n;
  let beforeReceived = 0n;
  let afterSent = 0n;
  let afterReceived = 0n;
  let beforeAudioSent = 0n;
  let beforeAudioReceived = 0n;
  let afterAudioSent = 0n;
  let afterAudioReceived = 0n;
  const parts: string[] = [];
  for (const side of ["publisher", "subscriber"] as const) {
    const start = initialBySide.get(side);
    const end = finalBySide.get(side);
    if (!start && !end) {
      parts.push(`${side}=empty`);
      continue;
    }
    assert(start && end, `${peerLabel} ${side}: transport appeared or disappeared during audio`);
    beforeSent += start.bytesSent;
    beforeReceived += start.bytesReceived;
    afterSent += end.bytesSent;
    afterReceived += end.bytesReceived;
    beforeAudioSent += start.audioPacketsSent;
    beforeAudioReceived += start.audioPacketsReceived;
    afterAudioSent += end.audioPacketsSent;
    afterAudioReceived += end.audioPacketsReceived;
    parts.push(`${side}=${end.transport}:${end.remoteAddress}:${end.remotePort}`);
  }
  assert(
    afterSent > beforeSent && afterReceived > beforeReceived,
    `${peerLabel}: expected total bytes to grow in both directions during audio`,
  );
  assert(
    afterAudioSent > beforeAudioSent && afterAudioReceived > beforeAudioReceived,
    `${peerLabel}: expected audio packet counts to grow in both directions during audio`,
  );
  return `TCP_CHECK ${peerLabel} ${parts.join(" ")}`;
}

async function subscribedAudio(room: Room, peer: MediaPeer): Promise<Track> {
  const deadline = performance.now() + 5_000;
  do {
    const participant = room.remoteParticipants.get(peer.identity);
    for (const publication of participant?.trackPublications.values() ?? []) {
      if (!publication.subscribed || !publication.track) continue;
      assert(publication.kind === TrackKind.KIND_AUDIO && publication.source === TrackSource.SOURCE_MICROPHONE,
        "received a subscription other than the peer's microphone audio");
      // Both observed identities must match the claims already checked for stable user values.
      assert(room.remoteParticipants.size === 1 && participant?.identity === peer.identity && participant.name === peer.name,
        "unexpected remote participant");
      assert(participant.metadata === "" && Object.keys(participant.attributes).length === 0,
        "LiveKit participant exposes metadata or attributes");
      return publication.track;
    }
    await delay(20);
  } while (performance.now() < deadline);
  throw new Error("timed out waiting for a LiveKit microphone subscription");
}

function hasTone(samples: Int16Array, frequency: number): boolean {
  let sine = 0;
  let cosine = 0;
  let energy = 0;
  for (const [index, sample] of samples.entries()) {
    const phase = 2 * Math.PI * frequency * index / sampleRate;
    sine += sample * Math.sin(phase);
    cosine += sample * Math.cos(phase);
    energy += sample ** 2;
  }
  // Measure the expected frequency independently of the frame's starting phase.
  const amplitude = 2 * Math.hypot(sine, cosine) / samples.length;
  return amplitude >= 1_000 && amplitude / Math.SQRT2 >= 0.75 * Math.sqrt(energy / samples.length);
}

async function receiveAudio(track: Track, frequency: number): Promise<void> {
  const reader = new AudioStream(track, { sampleRate, numChannels: 1, frameSizeMs: 20 }).getReader();
  const timer = setTimeout(() => { void reader.cancel().catch(() => undefined); }, 5_000);
  try {
    let consecutive = 0;
    while (consecutive < 6) {
      const frame = await reader.read();
      assert(!frame.done, "expected sustained tone on the subscribed track");
      consecutive = hasTone(frame.value.data, frequency) ? consecutive + 1 : 0;
    }
  } finally {
    clearTimeout(timer);
    await reader.cancel();
    reader.releaseLock();
  }
}

async function verifyLiveKitMedia(callId: CallId, peers: readonly [MediaPeer, MediaPeer]): Promise<void> {
  assert(peers.every(({ access }) => access.serverUrl === liveKitOrigin), "expected the local LiveKit origin");
  const rooms = [new Room(), new Room()] as const;
  const sources = rooms.map(() => new AudioSource(sampleRate, 1));
  const tracks = sources.map((source) => LocalAudioTrack.createAudioTrack("consent-e2e", source));
  try {
    for (const index of [0, 1] as const) {
      const room = rooms[index];
      const peer = peers[index];
      await room.connect(liveKitOrigin, peer.access.token, { autoSubscribe: true, dynacast: false }).catch(() => {
        throw new Error("failed to connect a media peer to local LiveKit");
      });
      assert(room.name === callId && room.localParticipant?.identity === peer.identity,
        "LiveKit connected to the wrong room or participant");
      const options = new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE });
      await room.localParticipant.publishTrack(tracks[index]!, options);
    }
    const subscriptions = await Promise.all([subscribedAudio(rooms[0], peers[1]), subscribedAudio(rooms[1], peers[0])]);
    const statsBefore = expectedTcpPort !== undefined
      ? await Promise.all([rooms[0].getRtcStats(), rooms[1].getRtcStats()])
      : undefined;
    const sendAudio = async (source: AudioSource, frequency: number) => {
      const data = Int16Array.from({ length: frameSamples },
        (_, sample) => Math.round(8_000 * Math.sin(2 * Math.PI * frequency * sample / sampleRate)));
      const frame = new AudioFrame(data, sampleRate, 1, frameSamples);
      for (let index = 0; index < 30; index++) {
        await source.captureFrame(frame);
        await delay(20);
      }
    };
    const results = await Promise.allSettled([
      receiveAudio(subscriptions[0], tones[1]), receiveAudio(subscriptions[1], tones[0]),
      sendAudio(sources[0]!, tones[0]), sendAudio(sources[1]!, tones[1]),
    ]);
    assert(results.every((result) => result.status === "fulfilled"), audioFailure);
    if (expectedTcpPort !== undefined && statsBefore !== undefined) {
      const statsAfter = await Promise.all([rooms[0].getRtcStats(), rooms[1].getRtcStats()]);
      for (const index of [0, 1] as const) {
        console.log(assertTcpTransportStable(statsBefore[index], statsAfter[index], expectedTcpPort, `peer=${index}`));
      }
    }
  } finally {
    try {
      const disconnected = await Promise.allSettled(rooms.map((room) => room.disconnect()));
      const closed = await Promise.allSettled(tracks.map((track) => track.close()));
      assert([...disconnected, ...closed].every((result) => result.status === "fulfilled"), "LiveKit media cleanup failed");
    } finally {
      await dispose();
    }
  }
}

process.once("message", ({ callId, peers }: { callId: CallId; peers: readonly [MediaPeer, MediaPeer] }) => {
  process.disconnect?.();
  void verifyLiveKitMedia(callId, peers).catch((error: unknown) => {
    if (expectedTcpPort !== undefined) {
      console.error(error instanceof Error ? error.message : String(error));
    }
    process.exitCode = error instanceof assert.AssertionError && error.message === audioFailure ? 2 : 1;
  });
});
