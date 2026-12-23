// Reviewer's stricter double of @livekit/rtc-node 1.2.4 (no network). Differences to scripts/test-support/fake-rtc:
// - AudioStream is a real ReadableStream; it NEVER ends by itself, only by cancel() (src/audio_stream.ts teardown) or eos.
// - Sound and counters exist only if the other side really called captureFrame with it.
// - A second getRtcStats is only right after sound flowed. Order of calls is logged to stderr when STRICT_LOG is set.
// STRICT_CASE: good | silent | oneway | stall (drop, no eos) | eos (drop, streams end) | reconnecting (drop, still "connected")
//              | dropafter (drop between the last tone and the second look) | statserror (the second look is refused)
import { setTimeout as delay } from "node:timers/promises";

const mode = process.env.STRICT_CASE ?? "good";
const log = (text) => { if (process.env.STRICT_LOG) process.stderr.write(`CALL ${text}\n`); };
const rooms = [];
const sources = [];
const streams = [];
let captured = 0;
let dead = false;
export const TrackKind = { KIND_AUDIO: 1 };
export const TrackSource = { SOURCE_MICROPHONE: 2 };
export class TrackPublishOptions { constructor(o) { Object.assign(this, o); } }
export class AudioFrame {
  constructor(data, sampleRate, channels, samplesPerChannel) { Object.assign(this, { data, sampleRate, channels, samplesPerChannel }); }
}
const drop = () => {
  log("DROP");
  dead = true;
  if (mode !== "reconnecting") for (const room of rooms) room.isConnected = false;
  if (mode === "eos") for (const s of streams) s.end();
};
export class AudioSource {
  constructor() { this.index = sources.length; this.frames = 0; sources.push(this); }
  async captureFrame(frame) {
    captured += 1;
    if (["stall", "eos", "reconnecting"].includes(mode) && captured === 6) drop();
    if (dead) return;
    this.frames += 1;
    const mute = mode === "silent" || (mode === "oneway" && this.index === 1);
    const data = mute ? new Int16Array(frame.data.length) : frame.data;
    for (const s of streams) if (s.from === this.index) s.push(data);
  }
}
export class LocalAudioTrack {
  static createAudioTrack(_name, source) { return { source, close: async () => { log("track.close"); } }; }
}
export const dispose = async () => { log("dispose"); };

const side = (sent, received) => [
  { stats: { case: "transport", value: { rtc: { id: "T01" }, transport: { selectedCandidatePairId: "p" } } } },
  { stats: { case: "candidatePair", value: { rtc: { id: "p" }, candidatePair: { nominated: true, localCandidateId: "L", remoteCandidateId: "R", bytesSent: 2000n + sent * 150n, bytesReceived: 2000n + received * 150n } } } },
  { stats: { case: "localCandidate", value: { rtc: { id: "L" }, candidate: { protocol: "tcp", port: 5 } } } },
  { stats: { case: "remoteCandidate", value: { rtc: { id: "R" }, candidate: { protocol: "tcp", address: "127.0.0.1", port: 17881 } } } },
  { stats: { case: "outboundRtp", value: { stream: { kind: "audio", transportId: "T01" }, sent: { bytesSent: sent * 100n, packetsSent: sent } } } },
  { stats: { case: "inboundRtp", value: { stream: { kind: "audio", transportId: "T01" }, inbound: { bytesReceived: received * 100n }, received: { packetsReceived: received } } } },
];

export class Room {
  constructor() { this.index = rooms.length; this.looks = 0; this.isConnected = false; rooms.push(this); }
  async connect(_url, token) {
    const { name, peers, index } = JSON.parse(token);
    const other = peers[1 - index];
    this.isConnected = true;
    this.name = name;
    this.remoteParticipants = new Map();
    this.localParticipant = {
      identity: peers[index],
      publishTrack: async (track) => {
        log(`publish ${index}`);
        this.published = track;
      },
    };
    const self = this;
    // The other side's track shows up only after it was published, as in the real library.
    void (async () => {
      while (!rooms[1 - self.index]?.published) await delay(5);
      self.remoteParticipants.set(other, {
        identity: other, name: other, metadata: "", attributes: {},
        trackPublications: new Map([["a", { subscribed: true, track: { from: 1 - self.index }, kind: 1, source: 2 }]]),
      });
    })();
  }
  async getRtcStats() {
    this.looks += 1;
    log(`stats ${this.index} look ${this.looks}`);
    if (this.looks === 2 && mode === "dropafter") this.isConnected = false;
    if (!this.isConnected) throw new Error("getRtcStats requires a connected room");
    if (this.looks === 2 && mode === "statserror") throw new Error("could not retrieve rtc stats");
    return { publisherStats: side(BigInt(sources[this.index].frames), BigInt(sources[1 - this.index].frames)), subscriberStats: [] };
  }
  async disconnect() { log(`disconnect ${this.index}`); this.isConnected = false; }
}

export class AudioStream extends ReadableStream {
  constructor(track) {
    const state = { from: track.from, open: true };
    super({
      start(controller) {
        state.push = (data) => { if (state.open) controller.enqueue({ data }); };
        state.end = () => { if (state.open) { state.open = false; try { controller.close(); } catch { /* closed */ } } };
      },
      cancel() { log(`stream cancel ${track.from}`); state.end(); },
    });
    streams.push(state);
  }
}
