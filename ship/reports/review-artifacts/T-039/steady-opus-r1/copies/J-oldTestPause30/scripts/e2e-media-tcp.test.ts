// Regression tests for assertTcpTransportStable (Opus R2 F-T-039-6/2, Astra R1 F-T-039-224/228/229).
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertTcpTransportStable, assertTonesHeard, verifyPostToneStats } from "./e2e-media.js";

interface Pair {
  id: string;
  protocol: string;
  localProtocol?: string;
  address: string | undefined;
  port: number;
  nominated: boolean;
  sent: bigint;
  received: bigint;
}
interface Options {
  selected?: string | undefined;
  transportId?: string;
  audioTransportId?: string;
  omitTransport?: boolean;
  transportSent?: bigint;
  transportReceived?: bigint;
  changes?: number | undefined;
  audio?: string[];
  audioSentBytes?: bigint;
  audioReceivedBytes?: bigint;
  audioSentPackets?: bigint;
  audioReceivedPackets?: bigint;
}

const side = (pairs: Pair[], opts: Options = {}, omitChanges = false) => {
  const {
    selected = pairs[0]?.id,
    transportId = "T01",
    audioTransportId = transportId,
    omitTransport = false,
    transportSent = 9_999n,
    transportReceived = 9_999n,
    changes = 1,
    audio = ["inboundRtp", "outboundRtp"],
    audioSentBytes = 1_000n,
    audioReceivedBytes = 1_000n,
    audioSentPackets = 10n,
    audioReceivedPackets = 10n,
  } = opts;
  return [
    ...pairs.flatMap((p) => [
      { stats: { case: "candidatePair", value: { rtc: { id: p.id }, candidatePair: { nominated: p.nominated, localCandidateId: `L${p.id}`, remoteCandidateId: `R${p.id}`, bytesSent: p.sent, bytesReceived: p.received } } } },
      { stats: { case: "localCandidate", value: { rtc: { id: `L${p.id}` }, candidate: { protocol: p.localProtocol ?? p.protocol, address: "127.0.0.1", port: 5 } } } },
      { stats: { case: "remoteCandidate", value: { rtc: { id: `R${p.id}` }, candidate: { protocol: p.protocol, address: p.address, port: p.port } } } },
    ]),
    ...(omitTransport ? [] : [{
      stats: {
        case: "transport",
        value: {
          rtc: { id: transportId },
          transport: {
            selectedCandidatePairId: selected,
            bytesSent: transportSent,
            bytesReceived: transportReceived,
            ...(omitChanges ? {} : { selectedCandidatePairChanges: changes }),
          },
        },
      },
    }]),
    ...audio.map((kind) => ({
      stats: {
        case: kind,
        value: kind === "inboundRtp"
          ? { stream: { kind: "audio", transportId: audioTransportId }, received: { packetsReceived: audioReceivedPackets }, inbound: { bytesReceived: audioReceivedBytes } }
          : { stream: { kind: "audio", transportId: audioTransportId }, sent: { packetsSent: audioSentPackets, bytesSent: audioSentBytes } },
      },
    })),
  ];
};

const tcp: Pair = { id: "t", protocol: "tcp", address: "127.0.0.1", port: 17881, nominated: true, sent: 2_951n, received: 3_276n };
const grown: Pair = { ...tcp, sent: 14_407n, received: 14_283n };
const udp: Pair = { ...tcp, id: "u", protocol: "udp", port: 7882 };
const run = (before: unknown, after: unknown, subBefore: unknown = [], subAfter: unknown = []) => assertTcpTransportStable(
  { publisherStats: before, subscriberStats: subBefore } as never,
  { publisherStats: after, subscriberStats: subAfter } as never,
  17881,
  "peer=0",
);

const goodAfter = (p: Pair = grown, opts: Options = {}) => side([p], {
  audioSentBytes: 7_500n,
  audioReceivedBytes: 7_200n,
  audioSentPackets: 40n,
  audioReceivedPackets: 38n,
  transportSent: 15_000n,
  transportReceived: 15_000n,
  ...opts,
});

test("control: a good single-connection run passes", () => {
  assert.equal(
    run(side([tcp]), goodAfter()),
    "TCP_CHECK peer=0 publisher=tcp:127.0.0.1:17881 subscriber=empty pairDelta=11456/11007 audioDelta=6500/6200 retiredPair=false",
  );
});
test("control: a good two-connection run passes", () => {
  run(side([tcp]), goodAfter(), side([tcp]), goodAfter());
});
test("refuses UDP before the tones, TCP after", () => assert.throws(() => run(side([udp]), goodAfter())));
test("refuses UDP on the subscriber", () => assert.throws(() => run(side([tcp]), goodAfter(), side([udp]), goodAfter(udp))));
test("refuses non-TCP local candidate protocol", () => assert.throws(() => run(side([{ ...tcp, localProtocol: "udp" }]), goodAfter({ ...grown, localProtocol: "udp" }))));
test("refuses the shared LiveKit port", () => assert.throws(() => run(side([{ ...tcp, port: 7881 }]), goodAfter({ ...grown, port: 7881 }))));
test("refuses a switch away from a UDP path that carried bytes", () => {
  const oldUdp: Pair = { ...udp, nominated: false };
  assert.throws(() => run(side([oldUdp], { selected: "u" }), side([grown, oldUdp], { changes: 2, audioSentBytes: 7_500n, audioReceivedBytes: 7_200n, audioSentPackets: 40n, audioReceivedPackets: 38n })));
  assert.throws(() => run(side([tcp, oldUdp], { changes: 2 }), side([grown, oldUdp], { changes: 2, audioSentBytes: 7_500n, audioReceivedBytes: 7_200n, audioSentPackets: 40n, audioReceivedPackets: 38n })));
});
test("refuses a non-loopback remote address", () => {
  for (const address of ["172.23.0.2", "127.0.0.1.example.com", "1270.0.0.1", ""]) {
    assert.throws(() => run(side([{ ...tcp, address }]), goodAfter({ ...grown, address })), address);
  }
});
test("refuses when no checked connection carries received audio", () => {
  assert.throws(() => run(side([tcp], { audio: ["outboundRtp"] }), goodAfter(grown, { audio: ["outboundRtp"] })));
});
test("refuses when the checked connection carried no bytes during the tones", () => {
  // Audio delta is under the 256 B skew tolerance so this specifically tests the pair > 0 guard.
  assert.throws(() => run(
    side([tcp]),
    side([tcp], { audioSentBytes: 1_100n, audioReceivedBytes: 1_100n, audioSentPackets: 20n, audioReceivedPackets: 20n }),
  ));
});
test("checks pair growth per side: plenty on publisher cannot cover missing growth on subscriber", () => {
  const pubBefore = side([tcp]);
  const pubAfter = side([{ ...tcp, sent: tcp.sent + 20_000n, received: tcp.received + 20_000n }], {
    audioSentBytes: 2_000n, audioReceivedBytes: 2_000n, audioSentPackets: 20n, audioReceivedPackets: 20n,
  });
  const subBefore = side([tcp]);
  const subAfter = side([{ ...tcp, sent: tcp.sent + 1n, received: tcp.received + 1n }], {
    audioSentBytes: 5_000n, audioReceivedBytes: 5_000n, audioSentPackets: 30n, audioReceivedPackets: 30n,
  });
  assert.throws(() => run(pubBefore, pubAfter, subBefore, subAfter));
});
test("refuses duplicate candidatePair, localCandidate, remoteCandidate, or transport IDs within a side", () => {
  const base = side([tcp]);
  const dupPair = [...base, { stats: { case: "candidatePair", value: { rtc: { id: "t" }, candidatePair: { nominated: true, localCandidateId: "Lt", remoteCandidateId: "Rt", bytesSent: 1n, bytesReceived: 1n } } } }];
  const dupLocal = [...base, { stats: { case: "localCandidate", value: { rtc: { id: "Lt" }, candidate: { protocol: "tcp", address: "127.0.0.1", port: 5 } } } }];
  const dupRemote = [...base, { stats: { case: "remoteCandidate", value: { rtc: { id: "Rt" }, candidate: { protocol: "tcp", address: "127.0.0.1", port: 17881 } } } }];
  const dupTransport = [...base, { stats: { case: "transport", value: { rtc: { id: "T01" }, transport: { selectedCandidatePairId: "t", bytesSent: 1n, bytesReceived: 1n } } } }];
  for (const bad of [dupPair, dupLocal, dupRemote, dupTransport]) {
    assert.throws(() => run(bad, goodAfter()));
  }
});
test("refuses a checked pair whose localCandidate is missing", () => {
  const withoutLocal = (list: ReturnType<typeof side>) => list.filter((e) => e.stats.case !== "localCandidate");
  assert.throws(() => run(withoutLocal(side([tcp])), withoutLocal(goodAfter())));
});
test("F-T-039-224a: refuses missing, empty, or unresolved selectedCandidatePairId", () => {
  assert.throws(() => run(side([tcp], { omitTransport: true }), goodAfter(grown, { omitTransport: true })));
  assert.throws(() => run(side([tcp], { selected: "" }), goodAfter(grown, { selected: "" })));
  assert.throws(() => run(side([{ ...tcp, nominated: false }], { selected: "missing" }), goodAfter({ ...grown, nominated: false }, { selected: "missing" })));
});
test("F-T-039-224b: refuses pair growing by only 1 byte while transport and audio totals grow", () => {
  assert.throws(() => run(side([tcp]), goodAfter({ ...tcp, sent: tcp.sent + 1n, received: tcp.received + 1n })));
});
test("F-T-039-224b: refuses audio attributed to an unverified transportId", () => {
  assert.throws(() => run(side([tcp], { audioTransportId: "OTHER" }), goodAfter(grown, { audioTransportId: "OTHER" })));
});
test("F-T-039-229: accepts a replaced TCP pair when the selected pair grows in both directions", () => {
  const before = side([tcp]);
  const after = side([{ ...tcp, id: "next", sent: 2_500n, received: 2_500n }], {
    selected: "next",
    changes: 2,
    audioSentBytes: 7_500n,
    audioReceivedBytes: 7_200n,
    audioSentPackets: 40n,
    audioReceivedPackets: 38n,
  });
  run(before, after);
});
test("F-T-039-228: assertTonesHeard rejects when any receiver fails", () => {
  assert.doesNotThrow(() => assertTonesHeard([
    { status: "fulfilled", value: undefined },
    { status: "fulfilled", value: undefined },
  ]));
  assert.throws(() => assertTonesHeard([
    { status: "fulfilled", value: undefined },
    { status: "rejected", reason: new Error("timeout") },
  ]));
});
test("GOOD RUN: TCP to TCP switch that settled before the tones is accepted", () => {
  run(side([tcp], { changes: 2 }), goodAfter(grown, { changes: 2 }));
});
test("GOOD RUN: TCP to TCP switch during the tones, sending on one pair and receiving on the other, is accepted", () => {
  const first: Pair = { ...tcp, id: "a" };
  const second: Pair = { ...tcp, id: "b", sent: 9_000n, received: 0n };
  run(side([first]), side([second, { ...first, received: 14_283n }], {
    selected: "b",
    changes: 2,
    audioSentBytes: 7_500n,
    audioReceivedBytes: 7_200n,
    audioSentPackets: 40n,
    audioReceivedPackets: 38n,
  }));
});
test("GOOD RUN: SDK without selectedCandidatePairChanges is accepted", () => {
  run(side([tcp], {}, true), side([grown], { audioSentBytes: 7_500n, audioReceivedBytes: 7_200n, audioSentPackets: 40n, audioReceivedPackets: 38n }, true));
});

test("F-T-039-261: per-side audio comparison catches sent and received shortfalls individually", () => {
  const plenty = side([{ ...tcp, sent: 40_000n, received: 40_000n }], {
    audioSentBytes: 8_000n, audioReceivedBytes: 8_000n, audioSentPackets: 40n, audioReceivedPackets: 40n,
  });
  const pubSentShort = side([{ ...tcp, sent: tcp.sent + 1n, received: 14_283n }], {
    audioSentBytes: 8_000n, audioReceivedBytes: 8_000n, audioSentPackets: 40n, audioReceivedPackets: 40n,
  });
  const pubRecvShort = side([{ ...tcp, sent: 14_407n, received: tcp.received + 1n }], {
    audioSentBytes: 8_000n, audioReceivedBytes: 8_000n, audioSentPackets: 40n, audioReceivedPackets: 40n,
  });
  assert.throws(() => run(side([tcp]), pubSentShort), /fell below/);
  assert.throws(() => run(side([tcp]), pubRecvShort), /fell below/);
  assert.throws(() => run(side([tcp]), plenty, side([tcp]), pubSentShort), /subscriber.*fell below/);
  assert.throws(() => run(side([tcp]), plenty, side([tcp]), pubRecvShort), /subscriber.*fell below/);
});

test("F-T-039-261: checks pair growth in both directions even with small audio delta", () => {
  assert.throws(() => run(
    side([tcp]),
    side([{ ...tcp, received: tcp.received + 1_000n }], {
      audioSentBytes: 1_100n, audioReceivedBytes: 1_100n, audioSentPackets: 20n, audioReceivedPackets: 20n,
    }),
  ), /both directions/);
  assert.throws(() => run(
    side([tcp]),
    side([{ ...tcp, sent: tcp.sent + 1_000n }], {
      audioSentBytes: 1_100n, audioReceivedBytes: 1_100n, audioSentPackets: 20n, audioReceivedPackets: 20n,
    }),
  ), /both directions/);
});

test("F-T-039-261: retired pair requires selected TCP pair growth in both directions", () => {
  for (const [sent, received] of [[0n, 0n], [2_500n, 0n], [0n, 2_500n]] as const) {
    assert.throws(() => run(
      side([tcp]),
      side([{ ...tcp, id: "next", sent, received }], {
        selected: "next",
        changes: 2,
        audioSentBytes: 8_000n,
        audioReceivedBytes: 8_000n,
        audioSentPackets: 40n,
        audioReceivedPackets: 40n,
      }),
    ), /retired pair/);
  }
});

test("F-T-039-228/261: verifyPostToneStats rejects empty results and receiver failures before reading final stats", async () => {
  const stats = { publisherStats: side([tcp]), subscriberStats: [] } as never;
  const after = { publisherStats: goodAfter(), subscriberStats: [] } as never;
  const out = await verifyPostToneStats(
    [{ status: "fulfilled", value: undefined }, { status: "fulfilled", value: undefined }],
    [stats, stats],
    async () => [after, after],
    17881,
  );
  assert.equal(out.length, 2);
  let readAfter = false;
  await assert.rejects(() => verifyPostToneStats(
    [{ status: "fulfilled", value: undefined }, { status: "rejected", reason: new Error("timeout") }],
    [stats, stats],
    async () => { readAfter = true; return [after, after]; },
    17881,
  ), /generated audio did not reach both LiveKit peers/);
  assert.equal(readAfter, false);
  await assert.rejects(() => verifyPostToneStats(
    [],
    [stats, stats],
    async () => [after, after],
    17881,
  ), /generated audio did not reach both LiveKit peers/);
});

test("F-T-039-228/761: live flow with fake-rtc passes good, exits 2 on silent and on lost connection", async () => {
  const scriptsDir = fileURLToPath(new URL("./", import.meta.url));
  const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
  const loaderUrl = pathToFileURL(join(yaarianDir, "node_modules", "tsx", "dist", "loader.mjs")).href;
  const runDir = mkdtempSync(join(tmpdir(), "yaarian-e2e-media-live-"));
  try {
    writeFileSync(join(runDir, "package.json"), JSON.stringify({ type: "module" }));
    copyFileSync(join(scriptsDir, "e2e-media.ts"), join(runDir, "e2e-media.ts"));
    const fakeRtcDir = join(runDir, "node_modules", "@livekit", "rtc-node");
    mkdirSync(fakeRtcDir, { recursive: true });
    copyFileSync(join(scriptsDir, "test-support", "fake-rtc", "index.js"), join(fakeRtcDir, "index.js"));
    writeFileSync(
      join(fakeRtcDir, "package.json"),
      JSON.stringify({ name: "@livekit/rtc-node", version: "0.0.0-double", type: "module", main: "index.js", exports: "./index.js" }),
    );

    const runCase = (mode: "good" | "silent" | "lost") => new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = fork(join(runDir, "e2e-media.ts"), [], {
        execArgv: ["--import", loaderUrl],
        env: { ...process.env, FAKE_CASE: mode, E2E_EXPECT_TCP_PORT: "17881" },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      });
      let output = "";
      child.stdout?.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
      child.stderr?.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
      const ids = ["a", "b"] as const;
      child.send({
        callId: "room",
        peers: ids.map((id, index) => ({
          identity: id,
          name: id,
          access: {
            serverUrl: "ws://localhost:7880",
            token: JSON.stringify({ name: "room", peers: ids, index }),
          },
        })),
      });
      child.once("exit", (code) => resolve({ code, output }));
    });

    const good = await runCase("good");
    assert.equal(good.code, 0, good.output);
    assert.equal((good.output.match(/TCP_CHECK/g) ?? []).length, 2, good.output);

    const silent = await runCase("silent");
    assert.equal(silent.code, 2, silent.output);
    assert.match(silent.output, /generated audio did not reach both LiveKit peers/);

    const lost = await runCase("lost");
    assert.equal(lost.code, 2, lost.output);
    assert.match(lost.output, /generated audio did not reach both LiveKit peers/);
    assert.doesNotMatch(lost.output, /getRtcStats requires a connected room/);
  } finally {
    rmSync(runDir, { recursive: true, force: true });
  }
});

test("F-T-039-263/763: refuses audio with traffic on unverified/missing/empty transports in final look, tolerates zero entries and first-look noise", () => {
  const unverifiedAudio = (
    base: ReturnType<typeof side>,
    kind: "outboundRtp" | "inboundRtp",
    transportId: string | undefined,
    bytes: bigint,
    packets: bigint,
  ) => [
    ...base,
    {
      stats: {
        case: kind,
        value: kind === "outboundRtp"
          ? { stream: { kind: "audio", ...(transportId === undefined ? {} : { transportId }) }, sent: { packetsSent: packets, bytesSent: bytes } }
          : { stream: { kind: "audio", ...(transportId === undefined ? {} : { transportId }) }, received: { packetsReceived: packets }, inbound: { bytesReceived: bytes } },
      },
    },
  ];
  // Final look: unknown/missing transport ID with sent or received traffic is refused.
  assert.throws(() => run(side([tcp]), unverifiedAudio(goodAfter(), "outboundRtp", "OTHER", 500n, 5n)), /no verified transport/);
  assert.throws(() => run(side([tcp]), unverifiedAudio(goodAfter(), "inboundRtp", "OTHER", 500n, 5n)), /no verified transport/);
  assert.throws(() => run(side([tcp]), unverifiedAudio(goodAfter(), "outboundRtp", undefined, 500n, 5n)), /no verified transport/);
  // Final look: empty side (no transport/pair) with received or sent audio traffic is refused.
  const emptyInbound = [
    { stats: { case: "inboundRtp", value: { stream: { kind: "audio" }, received: { packetsReceived: 5n }, inbound: { bytesReceived: 500n } } } },
  ];
  const emptyOutbound = [
    { stats: { case: "outboundRtp", value: { stream: { kind: "audio" }, sent: { packetsSent: 5n, bytesSent: 500n } } } },
  ];
  assert.throws(() => run(side([tcp]), goodAfter(), [], emptyInbound), /no transport/);
  assert.throws(() => run(side([tcp]), goodAfter(), [], emptyOutbound), /no transport/);
  // Final look: zero-byte, zero-packet entry without transportId does not fail a good run.
  run(side([tcp]), unverifiedAudio(goodAfter(), "outboundRtp", undefined, 0n, 0n));
  // First look: transient audio entry before its transport is known does not fail a good run.
  run(unverifiedAudio(side([tcp]), "outboundRtp", "OTHER", 500n, 5n), goodAfter());
});

test("F-T-039-281: pair that loses nomination while still listed in final stats does not look retired", () => {
  const zeroPair: Pair = { ...tcp, id: "idle", nominated: true, sent: 0n, received: 0n };
  const unnominatedZero: Pair = { ...zeroPair, nominated: false };
  const tinyGrown: Pair = { ...tcp, sent: tcp.sent + 1n, received: tcp.received + 1n };
  assert.throws(() => run(
    side([tcp, zeroPair], { selected: "t" }),
    side([tinyGrown, unnominatedZero], {
      selected: "t",
      audioSentBytes: 8_000n,
      audioReceivedBytes: 8_000n,
      audioSentPackets: 40n,
      audioReceivedPackets: 40n,
    }),
  ), /fell below/);
});
