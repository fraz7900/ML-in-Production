/** T-039 S4.2b: the reading line: what can be in it, when it is written, and what is read for it. */
import { createLineWriter, type LineFields, PHASES, TAPS, WHYS } from "../dev/harnessLine";
import { createReport, phaseOf, type Sample } from "../dev/harnessReport";
import { readSample } from "../dev/harnessStats";

const NONE: Sample = { up: null, down: null, bytesUp: null, bytesDown: null, energy: null, mic: null };

test("no line can carry a word that is not in the format", () => {
  const lines: string[] = [];
  const write = createLineWriter((line) => lines.push(line), () => 0);
  const pool = [...PHASES, ...WHYS, ...TAPS, "phase", "reading", "tap", "tcp", "acct_SECRET", "10.0.0.7", -1, 0, 1, 1.5, NaN, null, true, undefined];
  let seed = 7;
  const any = (): unknown => pool[(seed = (seed * 48_271) % 2_147_483_647) % pool.length];
  for (let index = 0; index < 20_000; index += 1) {
    const k = ["phase", "reading", "tap"][index % 3];
    write({ k, p: any(), b: any(), c: any(), why: any(), s: any(), up: { proto: any(), port: any() }, bytesUp: any(), mic: any(), extra: any() } as unknown as LineFields);
  }
  expect(lines.length).toBeGreaterThan(100);
  const allowed = new Set<unknown>([...PHASES, ...WHYS, ...TAPS, "phase", "reading", "tap", "tcp", "udp", "tls"]);
  for (const line of lines) {
    const words: unknown[] = [];
    JSON.parse(line.slice("YHARNESS1 ".length), (_key, value) => (typeof value === "string" && words.push(value), value));
    expect(words.filter((word) => !allowed.has(word))).toEqual([]);
  }
});

test("the exact lines of a good call and of a second one: c counts on, n goes on, taps come before the act", async () => {
  jest.useFakeTimers();
  const lines: string[] = [];
  const report = createReport(createLineWriter((line) => lines.push(line.replace(/"t":\d+,/, "")), () => 0), () => Date.now());
  let state = { phase: "idle", gen: 0, connected: false, peerAbsence: null as string | null, endedReason: null as string | null };
  let changed = () => undefined as void;
  const set = (next: Partial<typeof state>) => {
    state = { ...state, ...next };
    changed();
  };
  const acted: string[] = [];
  const controller = {
    snapshot: () => state,
    subscribe: (listener: () => void) => ((changed = listener), () => undefined),
    accept: () => acted.push(`accept after ${lines.length}`),
    hangUp: () => set({ phase: "ended", connected: false, endedReason: "hangup" }),
    blockPeer: async () => "ok" as const,
  };
  const stop = report.watch(controller as never, async () => ({ ...NONE, up: { proto: "tcp", port: 17881 }, bytesUp: 100, mic: true }));
  set({ phase: "incomingRinging", gen: 1 });
  controller.accept();
  set({ phase: "active", connected: true });
  await jest.advanceTimersByTimeAsync(5_000);
  controller.hangUp();
  expect(jest.getTimerCount()).toBe(0); // the timer has ended with the call
  await jest.advanceTimersByTimeAsync(20_000);
  set({ phase: "outgoingRinging", gen: 2, endedReason: null });
  set({ phase: "ended", endedReason: "expired" });
  stop();
  jest.useRealTimers();
  const at = (n: number, rest: string) => `YHARNESS1 {"v":1,"n":${n},${rest}}`;
  const sample = '"up":{"proto":"tcp","port":17881},"down":null,"bytesUp":100,"bytesDown":null,"energy":null,"mic":true';
  expect(lines).toEqual([
    at(1, '"k":"phase","p":"ringing","c":1,"why":null'),
    at(2, '"k":"tap","c":1,"b":"accept"'),
    at(3, '"k":"phase","p":"connected","c":1,"why":null'),
    at(4, `"k":"reading","c":1,"s":5,${sample}`),
    at(5, '"k":"tap","c":1,"b":"end"'),
    at(6, '"k":"phase","p":"ended","c":1,"why":"local"'),
    at(7, `"k":"reading","c":1,"s":5,${sample}`),
    at(8, '"k":"phase","p":"calling","c":2,"why":null'),
    at(9, '"k":"phase","p":"ended","c":2,"why":"missed"'),
  ]);
  expect(acted).toEqual(["accept after 2"]);
});

test("F-T-039-1122 (D-435): alone in the room is not yet 'connected'", () => {
  const snapshot = (peerAbsence: string | null) => ({ phase: "active", connected: true, peerAbsence }) as never;
  expect([phaseOf(snapshot("notYet")), phaseOf(snapshot(null))]).toEqual(["connecting", "connected"]);
});

test("F-T-039-1246: a selected path, a second connection and an energy land in exactly their own fields", async () => {
  // Each connection also holds numbers that must not be taken from it.
  const link = (protocol: string, port: number, bytesSent: number, bytesReceived: number, totalAudioEnergy: number) => ({
    getStats: async () =>
      new Map<string, object>([
        ["t", { type: "transport", selectedCandidatePairId: "p" }],
        ["p", { type: "candidate-pair", state: "succeeded", localCandidateId: "l", remoteCandidateId: "r", bytesSent, bytesReceived }],
        ["l", { type: "local-candidate", candidateType: "host" }],
        ["r", { type: "remote-candidate", protocol, port }],
        ["a", { type: "inbound-rtp", kind: "audio", totalAudioEnergy }],
      ]),
  });
  const pcManager = { publisher: link("udp", 7882, 100, 1, 9), subscriber: link("tcp", 7881, 2, 300, 0.25) };
  const track = { live: true, enabled: true, nativeMuted: false } as never;
  expect(await readSample({ room: { engine: { pcManager } } as never, track })).toEqual({
    up: { proto: "udp", port: 7882 },
    down: { proto: "tcp", port: 7881 },
    bytesUp: 100,
    bytesDown: 300,
    energy: 0.25,
    mic: true,
  });
});

test("readings: all pairs summed,a smaller sum reported as read, and null for what cannot be read", async () => {
  const stats = (sent: number[]) => ({ getStats: async () => new Map(sent.map((bytesSent, index) => [index, { type: "candidate-pair", bytesSent }])) });
  const room = (publisher: object) => ({ engine: { pcManager: { publisher } } }) as never;
  const track = { live: true, enabled: false, nativeMuted: false } as never;
  expect(await readSample({ room: room(stats([10, 5])), track })).toEqual({ ...NONE, bytesUp: 15, mic: false });
  expect((await readSample({ room: room(stats([3])), track: null })).bytesUp).toBe(3);
  expect(await readSample({ room: room({ getStats: () => Promise.reject(new Error("10.0.0.7")) }), track: null })).toEqual(NONE);
  expect(await readSample({ room: room({ getStats: async () => new Map([["bad", null]]) }), track: null })).toEqual(NONE); // F-T-039-1264
  // F-T-039-1365: one unreadable entry beside a good one: the connection is unknown, not smaller.
  expect(await readSample({ room: room({ getStats: async () => new Map([["ok", { type: "candidate-pair", bytesSent: 7 }], ["bad", null]]) }), track: null })).toEqual(NONE);
  jest.useFakeTimers();
  const hanging = readSample({ room: room({ getStats: () => new Promise(() => undefined) }), track: null });
  await jest.advanceTimersByTimeAsync(2_000);
  expect(await hanging).toEqual(NONE);
  jest.useRealTimers();
});
