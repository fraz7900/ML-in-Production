// Review scratch, round 3: made-up statistics that try to get a bad run past the check at cad7230d.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertTcpTransportStable } from "../../scripts/e2e-media.js";

interface Pair { id: string; protocol: string; address: string; port: number; nominated: boolean; sent: number; received: number }
interface Audio { out: number; in: number; kind?: string }
const list = (pairs: Pair[], selected: string, audio: Audio, transport?: { sent: number; received: number }) => [
  ...pairs.flatMap((p) => [
    { stats: { case: "candidatePair", value: { rtc: { id: p.id }, candidatePair: { nominated: p.nominated, localCandidateId: `L${p.id}`, remoteCandidateId: `R${p.id}`, bytesSent: BigInt(p.sent), bytesReceived: BigInt(p.received) } } } },
    { stats: { case: "localCandidate", value: { rtc: { id: `L${p.id}` }, candidate: { protocol: p.protocol, address: "127.0.0.1", port: 5 } } } },
    { stats: { case: "remoteCandidate", value: { rtc: { id: `R${p.id}` }, candidate: { protocol: p.protocol, address: p.address, port: p.port } } } },
  ]),
  { stats: { case: "transport", value: { transport: { selectedCandidatePairId: selected,
    bytesSent: BigInt(transport?.sent ?? pairs.reduce((n, p) => n + p.sent, 0)), bytesReceived: BigInt(transport?.received ?? pairs.reduce((n, p) => n + p.received, 0)) } } } },
  { stats: { case: "inboundRtp", value: { stream: { kind: audio.kind ?? "audio" }, received: { packetsReceived: BigInt(audio.in) } } } },
  { stats: { case: "outboundRtp", value: { stream: { kind: audio.kind ?? "audio" }, sent: { packetsSent: BigInt(audio.out) } } } },
];
const a: Pair = { id: "a", protocol: "tcp", address: "127.0.0.1", port: 17881, nominated: true, sent: 3_000, received: 3_000 };
const a2: Pair = { ...a, sent: 14_000, received: 14_000 };
const pre = { out: 13, in: 12 };
const post = { out: 54, in: 52 };
const run = (before: unknown, after: unknown, sb: unknown = [], sa: unknown = []) => assertTcpTransportStable(
  { publisherStats: before, subscriberStats: sb } as never, { publisherStats: after, subscriberStats: sa } as never, 17881, "peer=0");
const refused = (name: string, before: unknown, after: unknown, sb?: unknown, sa?: unknown) => test(`refuses: ${name}`, () => assert.throws(() => run(before, after, sb, sa)));

test("control: good run", () => { run(list([a], "a", pre), list([a2], "a", post)); });
const stray = (over: Partial<Pair>): Pair => ({ ...a, id: "x", nominated: false, sent: 500, received: 0, ...over });
refused("idle-looking UDP pair with sent bytes only, before", list([a, stray({ protocol: "udp" })], "a", pre), list([a2], "a", post));
refused("UDP pair with received bytes only, after", list([a], "a", pre), list([a2, stray({ protocol: "udp", sent: 0, received: 1 })], "a", post));
refused("other address that carried bytes", list([a], "a", pre), list([a2, stray({ address: "172.23.0.2" })], "a", post));
refused("shared port that carried bytes", list([a], "a", pre), list([a2, stray({ port: 7881 })], "a", post));
refused("UDP on the subscriber connection", list([a], "a", pre), list([a2], "a", post), list([stray({ protocol: "udp" })], "x", pre), list([stray({ protocol: "udp" })], "x", post));
refused("nothing received as audio", list([a], "a", pre), list([a2], "a", { ...post, in: pre.in }));
refused("nothing sent as audio", list([a], "a", pre), list([a2], "a", { ...post, out: pre.out }));
refused("set-up bytes grow, audio does not", list([a], "a", { out: 0, in: 0 }), list([a2], "a", { out: 0, in: 0 }));
refused("only video packets grow", list([a], "a", { ...pre, kind: "video" }), list([a2], "a", { ...post, kind: "video" }));
refused("audio counts grow, bytes do not", list([a], "a", pre), list([a], "a", post));
refused("a UDP pair used only between the samples and then removed (transport total shows it)",
  list([a], "a", pre), list([{ ...a, sent: 3_200, received: 3_200 }], "a", post, { sent: 14_000, received: 14_000 }));
test("good run: the first TCP pair is removed after a switch", () => {
  run(list([{ ...a, sent: 9_000, received: 9_000 }], "a", pre), list([{ ...a, id: "b", sent: 8_000, received: 8_000 }], "b", post, { sent: 17_000, received: 17_000 }));
});
