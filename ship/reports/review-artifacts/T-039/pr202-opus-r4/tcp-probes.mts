// Run from projects/yaarian: node_modules/.bin/tsx ../../data/r4/tcp-probes.mts <path to pr202-stats-probe.log>
// MEDIA=<file> checks another copy of e2e-media.ts. Synthetic statistics except the "real log" part.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const { assertTcpTransportStable: stable } = await import(pathToFileURL(process.env.MEDIA ?? "scripts/e2e-media.ts").href);

type A = { t?: string; s?: [bigint, bigint]; r?: [bigint, bigint] };            // [bytes, packets]
type P = { id: string; s: bigint; r: bigint; proto?: string; local?: string; nom?: boolean };
const side = (pairs: P[], tr: Array<[string | undefined, string]>, audio: A[]) => [
  ...pairs.flatMap((p) => [
    { stats: { case: "candidatePair", value: { rtc: { id: p.id }, candidatePair: { nominated: p.nom ?? true, localCandidateId: `L${p.id}`, remoteCandidateId: `R${p.id}`, bytesSent: p.s, bytesReceived: p.r } } } },
    { stats: { case: "localCandidate", value: { rtc: { id: `L${p.id}` }, candidate: { protocol: p.local ?? "tcp", port: 5 } } } },
    { stats: { case: "remoteCandidate", value: { rtc: { id: `R${p.id}` }, candidate: { protocol: p.proto ?? "tcp", address: "127.0.0.1", port: 17881 } } } },
  ]),
  ...tr.map(([id, sel]) => ({ stats: { case: "transport", value: { rtc: { id }, transport: { selectedCandidatePairId: sel } } } })),
  ...audio.flatMap((a) => [
    ...(a.s ? [{ stats: { case: "outboundRtp", value: { stream: { kind: "audio", transportId: a.t }, sent: { bytesSent: a.s[0], packetsSent: a.s[1] } } } }] : []),
    ...(a.r ? [{ stats: { case: "inboundRtp", value: { stream: { kind: "audio", transportId: a.t }, inbound: { bytesReceived: a.r[0] }, received: { packetsReceived: a.r[1] } } } }] : []),
  ]),
];
const T: Array<[string | undefined, string]> = [["T", "t"]];
const b = side([{ id: "t", s: 2000n, r: 2000n }], T, [{ t: "T", s: [1000n, 10n], r: [1000n, 10n] }]);
const show = (name: string, want: "pass" | "refuse", f: () => string) => {
  let got: string; try { got = `pass   ${f()}`; } catch (e) { got = `refuse ${(e as Error).message.split("\n")[0]}`; }
  console.log(`${got.startsWith(want) ? "as wanted" : "DIFFERENT"} | ${name} | ${got}`);
};
const run = (x: unknown, y: unknown, sx: unknown = [], sy: unknown = []) =>
  stable({ publisherStats: x, subscriberStats: sx }, { publisherStats: y, subscriberStats: sy }, 17881, "peer");
const good = (s: bigint, r: bigint, as = 8000n, ar = 8000n) =>
  side([{ id: "t", s, r }], T, [{ t: "T", s: [as, 40n], r: [ar, 40n] }]);

show("control", "pass", () => run(b, good(10_000n, 10_000n)));
show("one direction: only SENT falls short", "refuse", () => run(b, good(2_001n, 10_000n)));
show("one direction: only RECEIVED falls short", "refuse", () => run(b, good(10_000n, 2_001n)));
show("SENT short on subscriber, plenty on publisher", "refuse", () => run(b, good(40_000n, 40_000n), b, good(2_001n, 10_000n)));
show("pair counters go backwards", "refuse", () => run(b, good(1_000n, 1_000n)));
show("pair backwards by 1, audio equal bytes", "refuse", () => run(b, good(1_999n, 10_000n, 1000n)));
show("tolerance edge: 256 short", "pass", () => run(b, good(8_744n, 8_744n)));
show("tolerance edge: 257 short", "refuse", () => run(b, good(8_743n, 8_743n)));
show("audio bytes backwards, packets up (impossible order)", "refuse", () => run(b, good(2_001n, 2_001n, 500n, 500n)));
show("audio of one transport unknown to the list, a little on T", "refuse", () => run(b,
  side([{ id: "t", s: 3000n, r: 3000n }], T, [{ t: "T", s: [1100n, 11n], r: [1100n, 11n] }, { t: "OTHER", s: [9000n, 50n], r: [9000n, 50n] }])));
show("audio without transportId beside a little on T", "refuse", () => run(b,
  side([{ id: "t", s: 3000n, r: 3000n }], T, [{ t: "T", s: [1100n, 11n], r: [1100n, 11n] }, { s: [9000n, 50n], r: [9000n, 50n] }])));
const two: Array<[string | undefined, string]> = [["T", "t"], ["U", "u"]];
show("two transports, growth of one covers audio of the other", "refuse", () => run(
  side([{ id: "t", s: 0n, r: 0n }, { id: "u", s: 0n, r: 0n }], two, [{ t: "U", s: [0n, 0n], r: [0n, 0n] }]),
  side([{ id: "t", s: 20000n, r: 20000n }, { id: "u", s: 1n, r: 1n }], two, [{ t: "U", s: [7000n, 40n], r: [7000n, 40n] }])));
show("replaced pair grows 1 byte, audio 7000 (rule 229 as written)", "pass", () => run(b,
  side([{ id: "n", s: 1n, r: 1n }], [["T", "n"]], [{ t: "T", s: [8000n, 40n], r: [8000n, 40n] }])));
show("replaced pair, no growth", "refuse", () => run(b,
  side([{ id: "n", s: 0n, r: 0n }], [["T", "n"]], [{ t: "T", s: [8000n, 40n], r: [8000n, 40n] }])));
show("replaced by UDP pair", "refuse", () => run(b,
  side([{ id: "n", s: 9000n, r: 9000n, proto: "udp", local: "udp" }], [["T", "n"]], [{ t: "T", s: [8000n, 40n], r: [8000n, 40n] }])));
show("unused UDP local pair present, 0 bytes, not nominated", "pass", () => run(b,
  [...good(10_000n, 10_000n), ...side([{ id: "z", s: 0n, r: 0n, proto: "udp", local: "udp", nom: false }], [], [])]));
show("unused UDP pair carried 1 byte", "refuse", () => run(b,
  [...good(10_000n, 10_000n), ...side([{ id: "z", s: 1n, r: 0n, proto: "udp", local: "udp", nom: false }], [], [])]));
show("remote udp, local tcp", "refuse", () => run(b, side([{ id: "t", s: 10000n, r: 10000n, proto: "udp", local: "tcp" }], T, [{ t: "T", s: [8000n, 40n], r: [8000n, 40n] }])));
show("subscriber: audio but no pair and no transport", "refuse", () => run(b, good(10_000n, 10_000n), [], side([], [], [{ t: "T", r: [9000n, 50n] }])));

const log = process.argv[2];
if (log) for (const line of readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith('{"run"'))) {
  const { run: n, peers } = JSON.parse(line);
  const conv = (x: any) => [
    ...x.transports.map((t: any) => ({ stats: { case: "transport", value: { rtc: { id: t.id }, transport: { selectedCandidatePairId: t.selectedCandidatePairId } } } })),
    ...x.pairs.map((p: any) => ({ stats: { case: "candidatePair", value: { rtc: { id: p.id }, candidatePair: { nominated: p.nominated, localCandidateId: p.localId, remoteCandidateId: p.remoteId, bytesSent: BigInt(p.bytesSent), bytesReceived: BigInt(p.bytesReceived) } } } })),
    // the log holds no address; loopback is assumed here
    ...Object.entries<any>(x.cands).map(([id, c]) => ({ stats: { case: c.side, value: { rtc: { id }, candidate: { protocol: c.protocol, port: c.port, address: "127.0.0.1" } } } })),
    ...x.audio.map((a: any) => ({ stats: { case: a.case, value: { stream: { kind: "audio", transportId: a.transportId },
      sent: { bytesSent: BigInt(a.bytesSent ?? 0), packetsSent: BigInt(a.packetsSent ?? 0) }, inbound: { bytesReceived: BigInt(a.bytesReceived ?? 0) }, received: { packetsReceived: BigInt(a.packetsReceived ?? 0) } } } })),
  ];
  for (const p of peers) show(`real log run ${n} peer ${p.peer}`, "pass", () => stable(
    { publisherStats: conv(p.before.pub), subscriberStats: conv(p.before.sub) }, { publisherStats: conv(p.after.pub), subscriberStats: conv(p.after.sub) }, 17881, "peer"));
}
process.exit(0);
