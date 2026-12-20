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

const liveKitOrigin = "ws://localhost:7880";
const sampleRate = 48_000;
const frameSamples = sampleRate / 50;
const tones = [400, 700] as const;
const audioFailure = "generated audio did not reach both LiveKit peers";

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
    process.exitCode = error instanceof assert.AssertionError && error.message === audioFailure ? 2 : 1;
  });
});
