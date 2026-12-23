/**
 * @jest-environment node
 */
import { readSelectedTransport } from "../src/calls/liveKitStats";

const ADDRESS = "203.0.113.7";

/** The entries the Android module serialises for a sender: `[id, { type, id, ...members }]`. */
function report(overrides: { pair?: object; remote?: object; transport?: object | null; extra?: [string, object][] } = {}) {
  const transport = overrides.transport === undefined ? { selectedCandidatePairId: "CP1" } : overrides.transport;
  const entries: [string, object][] = [
    ["OT01", { type: "outbound-rtp", id: "OT01", transportId: "T01" }],
    ...(transport === null ? [] : [["T01", { type: "transport", id: "T01", ...transport }] as [string, object]]),
    ["CP1", { type: "candidate-pair", id: "CP1", localCandidateId: "L1", remoteCandidateId: "R1", nominated: true, state: "succeeded", ...overrides.pair }],
    ["L1", { type: "local-candidate", id: "L1", protocol: "tcp", address: "10.0.0.2", ip: "10.0.0.2", port: 40000, candidateType: "host" }],
    ["R1", { type: "remote-candidate", id: "R1", protocol: "tcp", address: ADDRESS, ip: ADDRESS, port: 7881, candidateType: "host", ...overrides.remote }],
    ...(overrides.extra ?? []),
  ];
  return new Map(entries);
}

describe("selected transport from a stats report", () => {
  test("reads the protocol and remote port of the transport's selected candidate pair", () => {
    expect(readSelectedTransport(report())).toEqual({ transport: "tcp", remotePort: 7881 });
    expect(readSelectedTransport(report({ remote: { protocol: "UDP", port: 7882 } }))).toEqual({ transport: "udp", remotePort: 7882 });
  });

  // F-T-039-81: over adb reverse the server can see another source address/port, yielding a prflx local candidate.
  test("keeps a peer-reflexive (prflx) local candidate readable", () => {
    const prflx: [string, object][] = [["L1", { type: "local-candidate", id: "L1", protocol: "tcp", port: 40000, candidateType: "prflx" }]];
    expect(readSelectedTransport(report({ extra: prflx }))).toEqual({ transport: "tcp", remotePort: 7881 });
  });

  test("returns a new object with exactly those two fields: no address can reach a log or a screen", () => {
    const result = readSelectedTransport(report({ remote: { relatedAddress: ADDRESS, url: `stun:${ADDRESS}` } }));
    expect(Object.keys(result ?? {}).sort()).toEqual(["remotePort", "transport"]);
    expect(JSON.stringify(result)).not.toContain(ADDRESS);
  });

  test("the selected pair wins over another nominated, succeeded pair", () => {
    const extra: [string, object][] = [
      ["CP0", { type: "candidate-pair", id: "CP0", remoteCandidateId: "R0", nominated: true, state: "succeeded" }],
      ["R0", { type: "remote-candidate", id: "R0", protocol: "udp", port: 1111 }],
    ];
    expect(readSelectedTransport(report({ extra }))).toEqual({ transport: "tcp", remotePort: 7881 });
  });

  test("without a selected pair id on the transport, only a single pair flagged selected counts", () => {
    expect(readSelectedTransport(report({ transport: null, pair: { selected: true } }))).toEqual({ transport: "tcp", remotePort: 7881 });
    expect(readSelectedTransport(report({ transport: null }))).toBeNull(); // nominated and succeeded is not "in use"
    const second: [string, object][] = [["CP2", { type: "candidate-pair", id: "CP2", remoteCandidateId: "R1", selected: true, state: "succeeded" }]];
    expect(readSelectedTransport(report({ transport: null, pair: { selected: true }, extra: second }))).toBeNull();
  });

  test("a selected pair that has not succeeded, or goes through a relay, says nothing", () => {
    expect(readSelectedTransport(report({ pair: { state: "in-progress" } }))).toBeNull();
    const relay: [string, object][] = [["L1", { type: "local-candidate", id: "L1", protocol: "udp", port: 40000, candidateType: "relay" }]];
    expect(readSelectedTransport(report({ extra: relay }))).toBeNull();
    const srflx: [string, object][] = [["L1", { type: "local-candidate", id: "L1", protocol: "udp", port: 40000, candidateType: "srflx" }]];
    expect(readSelectedTransport(report({ extra: srflx }))).toEqual({ transport: "tcp", remotePort: 7881 });
    const prflx: [string, object][] = [["L1", { type: "local-candidate", id: "L1", protocol: "udp", port: 40000, candidateType: "prflx" }]];
    expect(readSelectedTransport(report({ extra: prflx }))).toEqual({ transport: "tcp", remotePort: 7881 });
  });

  test("anything unknown is null, never a guess", () => {
    const unknown: unknown[] = [
      undefined,
      null,
      {},
      "report",
      new Map(),
      report({ transport: { selectedCandidatePairId: "CP9" } }),
      report({ pair: { remoteCandidateId: "R9" } }),
      report({ pair: { remoteCandidateId: "L1" } }), // not a remote candidate
      report({ remote: { protocol: "sctp" } }),
      report({ remote: { protocol: undefined } }),
      report({ remote: { port: "7881" } }),
      report({ remote: { port: 0 } }),
      report({ remote: { port: 65536 } }),
      report({ remote: { port: 7881.5 } }),
    ];
    for (const value of unknown) expect(readSelectedTransport(value)).toBeNull();
    expect.assertions(unknown.length);
  });

  test("a missing or unknown local candidate is null, never treated as a non-relay", () => {
    const cases: unknown[] = [
      report({ pair: { localCandidateId: undefined } }),
      report({ pair: { localCandidateId: "L9" } }),
      report({ extra: [["L1", { type: "local-candidate", id: "L1", protocol: "tcp", port: 40000 }]] }),
      report({ extra: [["L1", { type: "local-candidate", id: "L1", protocol: "tcp", port: 40000, candidateType: 123 }]] }),
    ];
    for (const value of cases) expect(readSelectedTransport(value)).toBeNull();
    expect.assertions(cases.length);
  });
});
