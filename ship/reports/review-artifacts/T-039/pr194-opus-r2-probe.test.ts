/**
 * @jest-environment node
 *
 * Probes for the Opus round-2 review of PR #194 (head 7e33cb3d). Copy to `apps/mobile/__tests__/`. All GREEN on that head.
 */
import { createAudioQueue } from "../src/calls/audioQueue";
import { NATIVE_CAPTURE_ENABLED } from "../src/calls/captureConfig";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { readSelectedTransport } from "../src/calls/liveKitStats";
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import type { AppEnvironment } from "../src/config";
import { START_MS, validToken } from "../test-support/callFakes";
import { FakeAudioBridge, joinRequest } from "../test-support/mediaFakes";
import { loadSdk } from "../test-support/sdkRoomHarness";

const sdk = loadSdk();

/** Two TCP connections to the same port, as WebRTC opens over loopback; `selected` is the one in use now. */
function report(selected: string | undefined, localType: string) {
  return new Map<string, object>([
    ["T1", { type: "transport", ...(selected === undefined ? {} : { selectedCandidatePairId: selected }) }],
    ["CP1", { type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "L1", remoteCandidateId: "R1" }],
    ["CP2", { type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "L2", remoteCandidateId: "R1" }],
    ["L1", { type: "local-candidate", protocol: "tcp", port: 9, tcpType: "active", candidateType: "host" }],
    ["L2", { type: "local-candidate", protocol: "tcp", port: 41000, candidateType: localType }],
    ["R1", { type: "remote-candidate", protocol: "tcp", port: 7881, candidateType: "host" }],
  ]);
}

test.each(["host", "prflx", "srflx"])("a direct TCP connection with a %s local candidate is read, before and after a switch", (type) => {
  expect(readSelectedTransport(report("CP1", type))).toEqual({ transport: "tcp", remotePort: 7881 });
  expect(readSelectedTransport(report("CP2", type))).toEqual({ transport: "tcp", remotePort: 7881 });
});

test("while no pair is selected (mid-switch) the reading is null", () => {
  expect(readSelectedTransport(report(undefined, "prflx"))).toBeNull();
});

async function connectedTo(serverUrl: string, environment: AppEnvironment | null): Promise<string[]> {
  const h = sdk.harness();
  const urls: string[] = [];
  const connect = h.room.connect;
  h.room.connect = (url, token, options) => {
    urls.push(url);
    return connect(url, token, options);
  };
  const media = createLiveKitMedia({
    sessionId: "S1",
    environment,
    createRoom: () => createSdkMediaRoom(h.room),
    audio: createAudioQueue(new FakeAudioBridge([])),
    capture: { requestPermission: () => Promise.resolve("denied" as const), acquire: () => Promise.resolve(null) },
    captureEnabled: NATIVE_CAPTURE_ENABLED,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => START_MS,
  });
  const join = await media.join(joinRequest({ token: () => Promise.resolve({ ...validToken(START_MS), serverUrl }) })).catch(() => null);
  join?.release();
  return urls;
}

test("the real room wrapper receives only the checked address", async () => {
  expect(NATIVE_CAPTURE_ENABLED).toBe(false);
  expect(await connectedTo("ws://127.0.0.1:7880", "development")).toEqual(["ws://127.0.0.1:7880"]);
  for (const [url, environment] of [
    ["ws://127.0.0.1:7880", "production"],
    ["ws://127.0.0.1:7880", "staging"],
    ["ws://127.0.0.1:7880", null],
    ["ws://192.168.1.5:7880", "development"],
    ["ws://media.example.com", "development"],
    ["ws://user:pw@127.0.0.1:7880", "development"],
    ["ws://127.0.0.1:7880/x?access_token=y", "development"],
  ] as [string, AppEnvironment | null][]) {
    expect([url, environment, await connectedTo(url, environment)]).toEqual([url, environment, []]);
  }
});
