// Proposed additions to scripts/e2e-media-tcp.test.ts. All pass at 5583b0b2; each fails on the broken copy it names.
// Run from projects/yaarian: MEDIA=<file> node_modules/.bin/tsx --test ../../data/r4/extra-media.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
const side = (id: string, sent: bigint, received: bigint, audio: bigint, packets: bigint) => [
  { stats: { case: "candidatePair", value: { rtc: { id }, candidatePair: { nominated: true, localCandidateId: "L", remoteCandidateId: "R", bytesSent: sent, bytesReceived: received } } } },
  { stats: { case: "localCandidate", value: { rtc: { id: "L" }, candidate: { protocol: "tcp" } } } },
  { stats: { case: "remoteCandidate", value: { rtc: { id: "R" }, candidate: { protocol: "tcp", address: "127.0.0.1", port: 17881 } } } },
  { stats: { case: "transport", value: { rtc: { id: "T" }, transport: { selectedCandidatePairId: id } } } },
  { stats: { case: "outboundRtp", value: { stream: { kind: "audio", transportId: "T" }, sent: { bytesSent: audio, packetsSent: packets } } } },
  { stats: { case: "inboundRtp", value: { stream: { kind: "audio", transportId: "T" }, inbound: { bytesReceived: audio }, received: { packetsReceived: packets } } } },
];
const start = side("t", 2_000n, 2_000n, 1_000n, 10n);
const load = async () => (await import(pathToFileURL(process.env.MEDIA ?? "scripts/e2e-media.ts").href)) as { assertTcpTransportStable: (...a: unknown[]) => string };
const run = async (pub: unknown, subBefore: unknown = [], subAfter: unknown = []) => (await load())
  .assertTcpTransportStable({ publisherStats: start, subscriberStats: subBefore }, { publisherStats: pub, subscriberStats: subAfter }, 17881, "peer");
const good = side("t", 10_000n, 10_000n, 8_000n, 40n);
const plenty = side("t", 40_000n, 40_000n, 8_000n, 40n);

test("control", async () => { await run(good); await run(plenty, start, good); });
test("drop SENT: only the sent bytes fall short", () => assert.rejects(run(side("t", 2_001n, 10_000n, 8_000n, 40n)), /fell below/));
test("drop RECEIVED: only the received bytes fall short", () => assert.rejects(run(side("t", 10_000n, 2_001n, 8_000n, 40n)), /fell below/));
test("sides summed SENT: publisher cannot cover the subscriber's sent bytes", () => assert.rejects(run(plenty, start, side("t", 2_001n, 10_000n, 8_000n, 40n)), /subscriber.*fell below/));
test("sides summed RECEIVED: publisher cannot cover the subscriber's received bytes", () => assert.rejects(run(plenty, start, side("t", 10_000n, 2_001n, 8_000n, 40n)), /subscriber.*fell below/));
test("growth in one direction only, little audio", async () => {
  await assert.rejects(run(side("t", 2_000n, 3_000n, 1_100n, 20n)), /both directions/);
  await assert.rejects(run(side("t", 3_000n, 2_000n, 1_100n, 20n)), /both directions/);
});
test("retired pair: the new pair must grow in both directions", async () => {
  for (const [s, r] of [[0n, 0n], [2_500n, 0n], [0n, 2_500n]] as const) await assert.rejects(run(side("n", s, r, 8_000n, 40n)), /retired pair/);
});
