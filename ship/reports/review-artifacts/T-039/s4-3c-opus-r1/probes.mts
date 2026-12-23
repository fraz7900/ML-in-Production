// Run from projects/yaarian: node_modules/.bin/tsx ../../data/s43c-opus-r1/probes.mts <pr202-stats-probe.log>
// MEDIA=<file> checks another copy of e2e-media.ts. Statistics are synthetic, or built from the real log.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const { assertTcpTransportStable: stable } = await import(pathToFileURL(process.env.MEDIA ?? "scripts/e2e-media.ts").href);

type A = { t?: string | undefined; s?: [bigint, bigint]; r?: [bigint, bigint] }; // [bytes, packets]
type P = { id: string; s: bigint; r: bigint; nom?: boolean };
const side = (pairs: P[], tr: Array<[string, string]>, audio: A[]) => [
  ...pairs.flatMap((p) => [
    { stats: { case: "candidatePair", value: { rtc: { id: p.id }, candidatePair: { nominated: p.nom ?? true, localCandidateId: `L${p.id}`, remoteCandidateId: `R${p.id}`, bytesSent: p.s, bytesReceived: p.r } } } },
    { stats: { case: "localCandidate", value: { rtc: { id: `L${p.id}` }, candidate: { protocol: "tcp", port: 5 } } } },
    { stats: { case: "remoteCandidate", value: { rtc: { id: `R${p.id}` }, candidate: { protocol: "tcp", address: "127.0.0.1", port: 17881 } } } },
  ]),
  ...tr.map(([id, sel]) => ({ stats: { case: "transport", value: { rtc: { id }, transport: { selectedCandidatePairId: sel } } } })),
  ...audio.flatMap((a) => [
    ...(a.s ? [{ stats: { case: "outboundRtp", value: { stream: { kind: "audio", transportId: a.t }, sent: { bytesSent: a.s[0], packetsSent: a.s[1] } } } }] : []),
    ...(a.r ? [{ stats: { case: "inboundRtp", value: { stream: { kind: "audio", transportId: a.t }, inbound: { bytesReceived: a.r[0] }, received: { packetsReceived: a.r[1] } } } }] : []),
  ]),
];
const T: Array<[string, string]> = [["T", "t"]];
const run = (x: unknown, y: unknown, sx: unknown = [], sy: unknown = []) =>
  stable({ publisherStats: x, subscriberStats: sx }, { publisherStats: y, subscriberStats: sy }, 17881, "peer");
const show = (name: string, want: "pass" | "refuse", f: () => string) => {
  let got: string;
  try { got = `pass   ${f()}`; } catch (e) { got = `refuse ${(e as Error).message.split("\n")[0]}`; }
  console.log(`${got.startsWith(want) ? "as wanted" : "DIFFERENT"} | ${name} | ${got}`);
};
const start = side([{ id: "t", s: 2820n, r: 1788n }], T, [{ t: "T", s: [1146n, 11n] }]); // like real run 1
const full: A = { t: "T", s: [8727n, 42n], r: [6438n, 31n] };
const grown: P = { id: "t", s: 11517n, r: 9381n };

console.log("--- good runs");
show("control, inbound entry appears late", "pass", () => run(start, side([grown], T, [full])));
show("two peer connections: publisher sends, subscriber receives", "pass", () => run(
  side([{ id: "t", s: 2820n, r: 1788n }], T, [{ t: "T", s: [1146n, 11n] }]), side([{ id: "t", s: 11517n, r: 2100n }], T, [{ t: "T", s: [8727n, 42n] }]),
  side([{ id: "t", s: 900n, r: 1500n }], T, []), side([{ id: "t", s: 1300n, r: 8900n }], T, [{ t: "T", r: [6438n, 31n] }])));
show("final: zero-byte entry without connection id beside good audio", "pass", () => run(start, side([grown], T, [full, { t: undefined, r: [0n, 0n] }, { t: "", s: [0n, 0n] }])));
show("final: subscriber side lists only a zero audio entry", "pass", () => run(start, side([grown], T, [full]), [], side([], [], [{ t: "", r: [0n, 0n] }])));
show("first look: audio without id, later on T (real byte counts)", "pass", () => run(side([{ id: "t", s: 2820n, r: 1788n }], T, [{ t: "", s: [1146n, 11n] }]), side([grown], T, [full])));
show("replaced pair still listed, lost nomination", "pass", () => run(start, side([{ id: "t", s: 5000n, r: 4000n, nom: false }, { id: "n", s: 6600n, r: 5500n }], [["T", "n"]], [full])));
show("replaced pair gone", "pass", () => run(start, side([{ id: "n", s: 6600n, r: 5500n }], [["T", "n"]], [full])));
show("idle nominated pair loses nomination, still listed", "pass", () => run(side([{ id: "t", s: 2820n, r: 1788n }, { id: "i", s: 0n, r: 0n }], T, [{ t: "T", s: [1146n, 11n] }]), side([grown, { id: "i", s: 0n, r: 0n, nom: false }], T, [full])));

console.log("--- bad runs");
show("281: idle pair loses nomination, still listed, 1 byte growth", "refuse", () => run(side([{ id: "t", s: 2820n, r: 1788n }, { id: "i", s: 0n, r: 0n }], T, [{ t: "T", s: [1146n, 11n] }]), side([{ id: "t", s: 2821n, r: 1789n }, { id: "i", s: 0n, r: 0n, nom: false }], T, [full])));
show("263: most audio on unknown transport", "refuse", () => run(start, side([grown], T, [full, { t: "OTHER", s: [9000n, 50n] }])));
show("263: received only, no id", "refuse", () => run(start, side([grown], T, [full, { t: undefined, r: [9000n, 50n] }])));
show("263: packets but no bytes, empty id as the SDK would send it", "refuse", () => run(start, side([grown], T, [full, { t: "", r: [0n, 5n] }])));
show("263: subscriber without connections, sent audio", "refuse", () => run(start, side([grown], T, [full]), [], side([], [], [{ t: "T", s: [900n, 5n] }])));
show("263 third case: two transports, growth of one covers audio of the other", "refuse", () => run(
  side([{ id: "t", s: 0n, r: 0n }, { id: "u", s: 0n, r: 0n }], [["T", "t"], ["U", "u"]], []),
  side([{ id: "t", s: 20000n, r: 20000n }, { id: "u", s: 1n, r: 1n }], [["T", "t"], ["U", "u"]], [{ t: "U", s: [7000n, 40n], r: [7000n, 40n] }])));
show("no audio during the tones, only what was skipped in the first look", "refuse", () => run(
  side([{ id: "t", s: 9000n, r: 9000n }], T, [{ t: "", s: [7000n, 40n], r: [7000n, 40n] }]),
  side([{ id: "t", s: 9100n, r: 9100n }], T, [{ t: "T", s: [7000n, 40n], r: [7000n, 40n] }])));

console.log("--- real log");
const conv = (x: any) => [
  ...x.transports.map((t: any) => ({ stats: { case: "transport", value: { rtc: { id: t.id }, transport: { selectedCandidatePairId: t.selectedCandidatePairId } } } })),
  ...x.pairs.map((p: any) => ({ stats: { case: "candidatePair", value: { rtc: { id: p.id }, candidatePair: { nominated: p.nominated, localCandidateId: p.localId, remoteCandidateId: p.remoteId, bytesSent: BigInt(p.bytesSent), bytesReceived: BigInt(p.bytesReceived) } } } })),
  ...Object.entries<any>(x.cands).map(([id, c]) => ({ stats: { case: c.side, value: { rtc: { id }, candidate: { protocol: c.protocol, port: c.port, address: "127.0.0.1" } } } })), // the log holds no address
  ...x.audio.map((a: any) => ({ stats: { case: a.case, value: { stream: { kind: "audio", transportId: a.transportId }, sent: { bytesSent: BigInt(a.bytesSent ?? 0), packetsSent: BigInt(a.packetsSent ?? 0) }, inbound: { bytesReceived: BigInt(a.bytesReceived ?? 0) }, received: { packetsReceived: BigInt(a.packetsReceived ?? 0) } } } })),
];
for (const line of readFileSync(process.argv[2]!, "utf8").split("\n").filter((l) => l.startsWith('{"run"'))) {
  const { run: n, peers } = JSON.parse(line);
  for (const p of peers) {
    const looks = [p.before.pub, p.before.sub, p.after.pub, p.after.sub];
    const ids = looks.flatMap((l: any) => l.audio.map((a: any) => `${a.case}:${a.transportId}`));
    show(`run ${n} peer ${p.peer}, transports ${looks.map((l: any) => l.transports.length).join("/")}, audio ${ids.join(",")}`, "pass", () =>
      run(conv(p.before.pub), conv(p.after.pub), conv(p.before.sub), conv(p.after.sub)));
  }
}
process.exit(0);
