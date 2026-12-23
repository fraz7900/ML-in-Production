// Review scratch, round 2: made-up statistics against the exported checks of e2e-media.ts at db794d86.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertTcpTransportStable } from "../../scripts/e2e-media.js";

interface Pair { id: string; protocol: string; address: string | undefined; port: number; nominated: boolean; sent: bigint; received: bigint }
interface Options { selected?: string | undefined; changes?: number | undefined; audio?: string[] }
const total = (pairs: Pair[], key: "sent" | "received") => pairs.reduce((sum, pair) => sum + pair[key], 0n);
const side = (pairs: Pair[], { selected = pairs[0]?.id, changes = 1, audio = ["inboundRtp", "outboundRtp"] }: Options = {}, omitChanges = false) => [
  ...pairs.flatMap((p) => [
    { stats: { case: "candidatePair", value: { rtc: { id: p.id }, candidatePair: { nominated: p.nominated, localCandidateId: `L${p.id}`, remoteCandidateId: `R${p.id}`, bytesSent: p.sent, bytesReceived: p.received } } } },
    { stats: { case: "localCandidate", value: { rtc: { id: `L${p.id}` }, candidate: { protocol: p.protocol, address: "127.0.0.1", port: 5 } } } },
    { stats: { case: "remoteCandidate", value: { rtc: { id: `R${p.id}` }, candidate: { protocol: p.protocol, address: p.address, port: p.port } } } },
  ]),
  { stats: { case: "transport", value: { transport: { selectedCandidatePairId: selected, bytesSent: total(pairs, "sent"), bytesReceived: total(pairs, "received"), ...(omitChanges ? {} : { selectedCandidatePairChanges: changes }) } } } },
  ...audio.map((kind) => ({ stats: { case: kind, value: kind === "inboundRtp"
    ? { stream: { kind: "audio" }, received: { packetsReceived: total(pairs, "received") / 100n } }
    : { stream: { kind: "audio" }, sent: { packetsSent: total(pairs, "sent") / 100n } } } })),
];
const tcp: Pair = { id: "t", protocol: "tcp", address: "127.0.0.1", port: 17881, nominated: true, sent: 2_951n, received: 3_276n };
const grown: Pair = { ...tcp, sent: 14_407n, received: 14_283n };
const udp: Pair = { ...tcp, id: "u", protocol: "udp", port: 7882 };
const run = (before: unknown, after: unknown, subBefore: unknown = [], subAfter: unknown = []) => assertTcpTransportStable(
  { publisherStats: before, subscriberStats: subBefore } as never, { publisherStats: after, subscriberStats: subAfter } as never, 17881, "peer=0");

test("control: a good single-connection run passes", () => {
  assert.equal(run(side([tcp]), side([grown])), "TCP_CHECK peer=0 publisher=tcp:127.0.0.1:17881 subscriber=empty");
});
test("control: a good two-connection run passes", () => { run(side([tcp]), side([grown]), side([tcp]), side([grown])); });
test("refuses UDP before the tones, TCP after", () => assert.throws(() => run(side([udp]), side([grown]))));
test("refuses UDP on the subscriber", () => assert.throws(() => run(side([tcp]), side([grown]), side([udp]), side([udp]))));
test("refuses the shared LiveKit port", () => assert.throws(() => run(side([{ ...tcp, port: 7881 }]), side([{ ...grown, port: 7881 }]))));
test("refuses a switch away from a UDP path that carried bytes", () => {
  const oldUdp: Pair = { ...udp, nominated: false };
  assert.throws(() => run(side([oldUdp], { selected: "u" }), side([grown, oldUdp], { changes: 2 })));
  assert.throws(() => run(side([tcp, oldUdp], { changes: 2 }), side([grown, oldUdp], { changes: 2 })), "UDP bytes before the first sample");
});
test("R1 gap: refuses a non-loopback remote address", () => {
  for (const address of ["172.23.0.2", "127.0.0.1.example.com", "1270.0.0.1", ""]) {
    assert.throws(() => run(side([{ ...tcp, address }]), side([{ ...grown, address }])), address);
  }
});
test("R1 gap: refuses when no checked connection carries received audio", () => {
  assert.throws(() => run(side([tcp], { audio: ["outboundRtp"] }), side([grown], { audio: ["outboundRtp"] })));
});
test("R2: refuses when the checked connection carried no bytes during the tones", () => assert.throws(() => run(side([tcp]), side([tcp]))));
test("GOOD RUN: TCP to TCP switch that settled before the tones is accepted", () => {
  run(side([tcp], { changes: 2 }), side([grown], { changes: 2 }));
});
test("GOOD RUN: TCP to TCP switch during the tones, sending on one pair and receiving on the other, is accepted", () => {
  const first: Pair = { ...tcp, id: "a" };
  const second: Pair = { ...tcp, id: "b", sent: 9_000n, received: 0n };
  run(side([first]), side([second, { ...first, received: 14_283n }], { changes: 2 }));
});
test("GOOD RUN: SDK without selectedCandidatePairChanges is accepted", () => { run(side([tcp], {}, true), side([grown], {}, true)); });
