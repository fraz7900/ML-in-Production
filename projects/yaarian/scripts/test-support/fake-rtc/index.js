/* global process */
// Double of @livekit/rtc-node for e2e-media.ts live-flow tests. No network, no LiveKit.
// FAKE_CASE: good | silent (receivers hear nothing) | lost (connection drops during tones)
import { setTimeout as delay } from "node:timers/promises";

const mode = process.env.FAKE_CASE ?? "good";
const rooms = [];
export const TrackKind = { KIND_AUDIO: 1 };
export const TrackSource = { SOURCE_MICROPHONE: 2 };
export class TrackPublishOptions {
  constructor(o) {
    Object.assign(this, o);
  }
}
export class AudioFrame {
  constructor(data) {
    this.data = data;
  }
}
export class AudioSource {
  async captureFrame() {
    /* nothing is sent */
  }
}
export class LocalAudioTrack {
  static createAudioTrack() {
    return { close: async () => undefined };
  }
}
export const dispose = async () => undefined;

const side = (bytes, audio, packets) => [
  { stats: { case: "transport", value: { rtc: { id: "T01" }, transport: { selectedCandidatePairId: "p" } } } },
  { stats: { case: "candidatePair", value: { rtc: { id: "p" }, candidatePair: { nominated: true, localCandidateId: "L", remoteCandidateId: "R", bytesSent: bytes, bytesReceived: bytes } } } },
  { stats: { case: "localCandidate", value: { rtc: { id: "L" }, candidate: { protocol: "tcp", port: 5 } } } },
  { stats: { case: "remoteCandidate", value: { rtc: { id: "R" }, candidate: { protocol: "tcp", address: "127.0.0.1", port: 17881 } } } },
  { stats: { case: "outboundRtp", value: { stream: { kind: "audio", transportId: "T01" }, sent: { bytesSent: audio, packetsSent: packets } } } },
  { stats: { case: "inboundRtp", value: { stream: { kind: "audio", transportId: "T01" }, inbound: { bytesReceived: audio }, received: { packetsReceived: packets } } } },
];

export class Room {
  constructor() {
    this.index = rooms.length;
    this.looks = 0;
    this.isConnected = false;
    rooms.push(this);
  }
  async connect(_url, token) {
    const { name, peers, index } = JSON.parse(token);
    const other = peers[1 - index];
    this.isConnected = true;
    this.name = name;
    this.localParticipant = { identity: peers[index], publishTrack: async () => undefined };
    this.remoteParticipants = new Map([[other, {
      identity: other,
      name: other,
      metadata: "",
      attributes: {},
      trackPublications: new Map([["a", { subscribed: true, track: { hz: index === 0 ? 700 : 400 }, kind: 1, source: 2 }]]),
    }]]);
  }
  async getRtcStats() {
    if (!this.isConnected) throw new Error("getRtcStats requires a connected room");
    this.looks += 1;
    return this.looks === 1
      ? { publisherStats: side(2000n, 1000n, 10n), subscriberStats: [] }
      : { publisherStats: side(12000n, 8000n, 40n), subscriberStats: [] };
  }
  async disconnect() {
    this.isConnected = false;
  }
}

export class AudioStream {
  constructor(track) {
    this.track = track;
  }
  getReader() {
    const { hz } = this.track;
    let frames = 0;
    return {
      read: async () => {
        await delay(10);
        frames += 1;
        if (mode === "lost" && frames === 3) {
          for (const room of rooms) room.isConnected = false;
          return { done: true };
        }
        if (mode === "silent" && frames === 20) return { done: true };
        const amplitude = mode === "good" ? 8000 : 0;
        return {
          done: false,
          value: {
            data: Int16Array.from({ length: 960 }, (_, i) =>
              Math.round(amplitude * Math.sin(2 * Math.PI * hz * i / 48000))),
          },
        };
      },
      cancel: async () => undefined,
      releaseLock: () => undefined,
    };
  }
}
