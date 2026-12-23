import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { RtcStats } from "@livekit/rtc-ffi-bindings";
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

function hasCandidatePairs(stats: readonly RtcStats[]): boolean {
  return stats.some((entry) => entry.stats.case === "candidatePair" || entry.stats.case === "transport");
}

function assertNominatedTcpPort(
  stats: readonly RtcStats[],
  expectedPort: number,
  label: string,
): { transport: string; remotePort: number } {
  const localCandidates = new Map<string, { protocol: string | undefined; port: number | undefined }>();
  const remoteCandidates = new Map<string, { protocol: string | undefined; port: number | undefined }>();
  const allPairs: Array<{ id: string | undefined; nominated: boolean; localId: string | undefined; remoteId: string | undefined }> = [];
  const selectedIds = new Set<string>();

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
      });
    } else if (entry.stats.case === "transport" && entry.stats.value.transport?.selectedCandidatePairId) {
      selectedIds.add(entry.stats.value.transport.selectedCandidatePairId);
    } else if (entry.stats.case === "candidatePair") {
      allPairs.push({
        id: entry.stats.value.rtc?.id,
        nominated: Boolean(entry.stats.value.candidatePair?.nominated),
        localId: entry.stats.value.candidatePair?.localCandidateId,
        remoteId: entry.stats.value.candidatePair?.remoteCandidateId,
      });
    }
  }
  const nominatedPairs = allPairs.filter((pair) => pair.nominated || (pair.id !== undefined && selectedIds.has(pair.id)));

  assert(nominatedPairs.length > 0, `${label}: no nominated ICE candidate pair found in RTC stats`);
  let matched: { transport: string; remotePort: number } | undefined;
  for (const pair of nominatedPairs) {
    const remote = pair.remoteId ? remoteCandidates.get(pair.remoteId) : undefined;
    const local = pair.localId ? localCandidates.get(pair.localId) : undefined;
    assert(remote, `${label}: nominated candidate pair is missing remote candidate stats`);
    const remoteProtocol = remote.protocol?.toLowerCase();
    const localProtocol = local?.protocol?.toLowerCase();
    assert.equal(remoteProtocol, "tcp", `${label}: expected remote transport tcp, got ${String(remoteProtocol)}`);
    assert.equal(remote.port, expectedPort, `${label}: expected remote port ${expectedPort}, got ${String(remote.port)}`);
    if (local !== undefined) {
      assert.equal(localProtocol, "tcp", `${label}: expected local transport tcp, got ${String(localProtocol)}`);
    }
    matched = { transport: remoteProtocol, remotePort: remote.port };
  }
  assert(matched, `${label}: no validated nominated candidate pair`);
  return matched;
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
    if (expectedTcpPort !== undefined) {
      for (const index of [0, 1] as const) {
        const stats = await rooms[index].getRtcStats();
        const activePub = hasCandidatePairs(stats.publisherStats);
        const activeSub = hasCandidatePairs(stats.subscriberStats);
        assert(activePub || activeSub, `peer ${index}: no active ICE transport in publisher or subscriber stats`);
        const parts: string[] = [];
        if (activePub) {
          const pub = assertNominatedTcpPort(stats.publisherStats, expectedTcpPort, `peer ${index} publisher`);
          parts.push(`publisher=${pub.transport}:${pub.remotePort}`);
        }
        if (activeSub) {
          const sub = assertNominatedTcpPort(stats.subscriberStats, expectedTcpPort, `peer ${index} subscriber`);
          parts.push(`subscriber=${sub.transport}:${sub.remotePort}`);
        }
        console.log(`TCP_CHECK peer=${index} ${parts.join(" ")}`);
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
