import { createAudioQueue, type AudioAck, type AudioBridge, type AudioLease, type AudioResult, type AudioRoute } from "../src/calls/audioQueue";
import { deferred } from "../test-support/storageFakes";

/** The queue chains several promise hops per command: a deeper flush than the controller tests need. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 40; turn += 1) await Promise.resolve();
};

const STARTED: AudioAck = { applied: true, sessionActive: true, route: "default" };
const STOPPED: AudioAck = { applied: true, sessionActive: false, route: "default" };

interface NativeCall {
  op: "start" | "stop" | "setRoute";
  args: unknown[];
  resolve: (ack: AudioAck) => void;
  reject: (error: unknown) => void;
}

/** A native bridge whose every command waits for the test to acknowledge it: the "paused native handler". */
function setup() {
  const calls: NativeCall[] = [];
  const order: string[] = [];
  const command =
    (op: NativeCall["op"]) =>
    (...args: unknown[]): Promise<AudioAck> => {
      const wait = deferred<AudioAck>();
      order.push(`${op}${args.length > 0 ? `:${String(args[0] && typeof args[0] === "object" ? "config" : args[0])}` : ""}`);
      calls.push({ op, args, resolve: wait.resolve, reject: wait.reject });
      return wait.promise;
    };
  const bridge: AudioBridge = { start: command("start"), stop: command("stop"), setRoute: command("setRoute") as AudioBridge["setRoute"] };
  const queue = createAudioQueue(bridge);
  const open = (sessionId = "S1", callId = "call_A", gen = 1): AudioLease => queue.open({ sessionId, callId, gen });
  return { queue, calls, order, open };
}

const result = (promise: Promise<AudioResult>) => {
  const box: { current: AudioResult | null } = { current: null };
  void promise.then((value) => {
    box.current = value;
  });
  return box;
};

describe("process-wide audio queue (design: Native audio lease and completion)", () => {
  test("starts with earpiece priority configured and resolves with the acknowledged state", async () => {
    const t = setup();
    const lease = t.open();
    const start = result(t.queue.start(lease));
    await settle();
    expect(t.calls[0]).toMatchObject({ op: "start", args: [{ earpieceFirst: true }] });
    t.calls[0]?.resolve(STARTED);
    await settle();
    expect(start.current).toEqual({ status: "done", ack: STARTED });
  });

  test("never advances on a timer or a bare promise: the next command waits for the previous acknowledgment", async () => {
    const t = setup();
    const lease = t.open();
    void t.queue.start(lease);
    const route = result(t.queue.setRoute(lease, "speaker"));
    await settle();
    expect(t.calls).toHaveLength(1);
    t.calls[0]?.resolve(STARTED);
    await settle();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]).toMatchObject({ op: "setRoute", args: ["speaker"] });
    t.calls[1]?.resolve({ ...STARTED, route: "speaker" });
    await settle();
    expect(route.current).toEqual({ status: "done", ack: { ...STARTED, route: "speaker" } });
  });

  describe("call B cannot begin while call A's queued stop could still execute", () => {
    test("B's start is not sent to native until A's stop is acknowledged", async () => {
      const t = setup();
      const a = t.open("S1", "call_A", 1);
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      t.queue.close(a);
      void t.queue.stop(a);
      const b = t.open("S1", "call_B", 2);
      const bStart = result(t.queue.start(b));
      await settle();
      expect(t.order).toEqual(["start:config", "stop"]);
      expect(bStart.current).toBeNull();
      t.calls[1]?.resolve(STOPPED);
      await settle();
      expect(t.order).toEqual(["start:config", "stop", "start:config"]);
      t.calls[2]?.resolve(STARTED);
      await settle();
      expect(bStart.current).toEqual({ status: "done", ack: STARTED });
    });
  });

  describe("stale commands", () => {
    test("a start queued for a lease that was closed before it ran never reaches native", async () => {
      const t = setup();
      const a = t.open();
      const first = t.open("S1", "call_X", 1);
      void t.queue.start(first);
      const stale = result(t.queue.start(a));
      t.queue.close(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      expect(stale.current).toEqual({ status: "stale" });
      expect(t.calls).toHaveLength(1);
    });

    test("a start that is acknowledged after its lease was closed is stopped at once and reported stale", async () => {
      const t = setup();
      const a = t.open();
      const start = result(t.queue.start(a));
      await settle();
      t.queue.close(a);
      t.calls[0]?.resolve(STARTED);
      await settle();
      expect(t.calls[1]).toMatchObject({ op: "stop" });
      t.calls[1]?.resolve(STOPPED);
      await settle();
      expect(start.current).toEqual({ status: "stale" });
    });

    test("A's late stop after B owns native audio does nothing", async () => {
      const t = setup();
      const a = t.open("S1", "call_A", 1);
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      t.queue.close(a);
      const aStop = t.queue.stop(a);
      await settle();
      t.calls[1]?.resolve(STOPPED);
      await aStop;
      const b = t.open("S1", "call_B", 2);
      void t.queue.start(b);
      await settle();
      t.calls[2]?.resolve(STARTED);
      await settle();
      const lateStop = result(t.queue.stop(a));
      await settle();
      expect(lateStop.current).toEqual({ status: "stale" });
      expect(t.calls).toHaveLength(3);
    });

    test("a stop for a lease that never started native audio is stale and sends nothing", async () => {
      const t = setup();
      const never = result(t.queue.stop(t.open()));
      await settle();
      expect(never.current).toEqual({ status: "stale" });
      expect(t.calls).toHaveLength(0);
    });

    test("route commands of a closed lease are stale, before and after the acknowledgment", async () => {
      const t = setup();
      const a = t.open();
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      const before = result(t.queue.setRoute(a, "speaker"));
      await settle();
      t.queue.close(a);
      t.calls[1]?.resolve({ ...STARTED, route: "speaker" });
      await settle();
      expect(before.current).toEqual({ status: "stale" });
      const after = result(t.queue.setRoute(a, "default"));
      await settle();
      expect(after.current).toEqual({ status: "stale" });
      expect(t.calls).toHaveLength(2);
    });

    test("A's late route result cannot override B's desired route", async () => {
      const t = setup();
      const a = t.open("S1", "call_A", 1);
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      const aRoute = result(t.queue.setRoute(a, "speaker"));
      await settle();
      t.queue.close(a);
      void t.queue.stop(a);
      const b = t.open("S1", "call_B", 2);
      void t.queue.start(b);
      const bRoute = result(t.queue.setRoute(b, "default"));
      t.calls[1]?.resolve({ ...STARTED, route: "speaker" }); // A's route ack arrives late
      await settle();
      t.calls[2]?.resolve(STOPPED);
      await settle();
      t.calls[3]?.resolve(STARTED);
      await settle();
      t.calls[4]?.resolve(STARTED);
      await settle();
      expect(aRoute.current).toEqual({ status: "stale" });
      expect(bRoute.current).toEqual({ status: "done", ack: STARTED });
      expect(t.calls.map((call) => call.args[0])).toEqual([{ earpieceFirst: true }, "speaker", undefined, { earpieceFirst: true }, "default"]);
    });
  });

  describe("lease identity", () => {
    test("a session replacement that reuses the numeric generation cannot use the old lease", async () => {
      const t = setup();
      const old = t.open("S1", "call_A", 1);
      t.queue.close(old);
      const fresh = t.open("S2", "call_A", 1);
      expect(fresh.id).not.toBe(old.id);
      expect(t.queue.isCurrent(old)).toBe(false);
      expect(t.queue.isCurrent(fresh)).toBe(true);
      const stale = result(t.queue.start(old));
      await settle();
      expect(stale.current).toEqual({ status: "stale" });
      expect(t.calls).toHaveLength(0);
    });

    test("transfer hands native ownership to the new lease; the old one loses eligibility at once", async () => {
      const t = setup();
      const joining = t.open("S1", "call_A", 1);
      void t.queue.start(joining);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      const active = t.queue.transfer(joining, 2);
      expect(active).not.toBeNull();
      expect(active?.owner).toEqual({ sessionId: "S1", callId: "call_A", gen: 2 });
      expect(t.queue.isCurrent(joining)).toBe(false);
      const oldRoute = result(t.queue.setRoute(joining, "speaker"));
      const newRoute = result(t.queue.setRoute(active as AudioLease, "speaker"));
      await settle();
      expect(oldRoute.current).toEqual({ status: "stale" });
      t.calls[1]?.resolve({ ...STARTED, route: "speaker" });
      await settle();
      expect(newRoute.current).toEqual({ status: "done", ack: { ...STARTED, route: "speaker" } });
      const oldStop = result(t.queue.stop(joining));
      await settle();
      expect(oldStop.current).toEqual({ status: "stale" });
      void t.queue.stop(active as AudioLease);
      await settle();
      expect(t.calls[2]).toMatchObject({ op: "stop" });
    });

    test("transfer before native audio was started, or after it became uncertain, yields nothing", async () => {
      const t = setup();
      const lease = t.open();
      expect(t.queue.transfer(lease, 2)).toBeNull();
      const start = result(t.queue.start(lease));
      await settle();
      t.calls[0]?.reject(new Error("native"));
      await settle();
      expect(start.current).toEqual({ status: "failed" });
      expect(t.queue.transfer(lease, 2)).toBeNull();
      expect(t.queue.isCurrent(lease)).toBe(true);
    });

    test("transfer of a closed lease yields nothing, even though it still owns native audio", async () => {
      const t = setup();
      const lease = t.open();
      void t.queue.start(lease);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      t.queue.close(lease);
      expect(t.queue.transfer(lease, 2)).toBeNull();
    });
  });

  describe("failed or uncertain native work holds the lease and fails closed", () => {
    test("a rejected stop keeps native ownership: B's start first confirms quiescence", async () => {
      const t = setup();
      const a = t.open("S1", "call_A", 1);
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      t.queue.close(a);
      const aStop = result(t.queue.stop(a));
      await settle();
      t.calls[1]?.reject(new Error("native"));
      await settle();
      expect(aStop.current).toEqual({ status: "failed" });
      const b = t.open("S1", "call_B", 2);
      const bStart = result(t.queue.start(b));
      await settle();
      expect(t.calls[2]).toMatchObject({ op: "stop" }); // quiescence check before any start
      t.calls[2]?.resolve(STOPPED);
      await settle();
      expect(t.calls[3]).toMatchObject({ op: "start" });
      t.calls[3]?.resolve(STARTED);
      await settle();
      expect(bStart.current).toEqual({ status: "done", ack: STARTED });
    });

    test("a start that cannot confirm the earlier session stopped fails closed and never starts", async () => {
      const t = setup();
      const a = t.open("S1", "call_A", 1);
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      t.queue.close(a);
      void t.queue.stop(a);
      await settle();
      t.calls[1]?.resolve({ applied: false, sessionActive: true, route: "default" }); // uncertain: still active
      await settle();
      const b = t.open("S1", "call_B", 2);
      const bStart = result(t.queue.start(b));
      await settle();
      t.calls[2]?.reject(new Error("native"));
      await settle();
      expect(bStart.current).toEqual({ status: "failed" });
      expect(t.calls.filter((call) => call.op === "start")).toHaveLength(1);
    });

    test.each([
      ["rejects", (call: NativeCall | undefined) => call?.reject(new Error("native"))],
      ["is not applied", (call: NativeCall | undefined) => call?.resolve({ applied: false, sessionActive: false, route: "default" })],
      ["leaves the session inactive", (call: NativeCall | undefined) => call?.resolve({ applied: true, sessionActive: false, route: "default" })],
      ["is not applied although the session reads active", (call: NativeCall | undefined) => call?.resolve({ applied: false, sessionActive: true, route: "default" })],
    ])("a start whose acknowledgment %s fails and the next command still runs", async (_name, answer) => {
      const t = setup();
      const lease = t.open();
      const start = result(t.queue.start(lease));
      const route = result(t.queue.setRoute(lease, "speaker"));
      await settle();
      answer(t.calls[0]);
      await settle();
      expect(start.current).toEqual({ status: "failed" });
      expect(route.current).not.toBeNull();
    });

    test("a start while another lease still owns native audio and is not being stopped fails closed", async () => {
      const t = setup();
      const a = t.open("S1", "call_A", 1);
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      const b = t.open("S1", "call_B", 2);
      const bStart = result(t.queue.start(b));
      await settle();
      expect(bStart.current).toEqual({ status: "failed" });
      expect(t.calls.filter((call) => call.op === "start")).toHaveLength(1);
    });

    test("a stop whose acknowledgment is not applied is failed and keeps the lease held", async () => {
      const t = setup();
      const a = t.open();
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      const stop = result(t.queue.stop(a));
      await settle();
      t.calls[1]?.resolve({ applied: false, sessionActive: false, route: "default" });
      await settle();
      expect(stop.current).toEqual({ status: "failed" });
      expect(t.queue.transfer(a, 2)).toBeNull(); // uncertain: the session is not confirmed
    });

    test("a route change whose acknowledgment is not applied is failed", async () => {
      const t = setup();
      const lease = t.open();
      void t.queue.start(lease);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      const route = result(t.queue.setRoute(lease, "speaker"));
      await settle();
      t.calls[1]?.resolve({ applied: false, sessionActive: true, route: "default" });
      await settle();
      expect(route.current).toEqual({ status: "failed" });
    });

    test("a route change from a current lease that never owned native audio is stale and sends nothing", async () => {
      const t = setup();
      const route = result(t.queue.setRoute(t.open(), "speaker"));
      await settle();
      expect(route.current).toEqual({ status: "stale" });
      expect(t.calls).toHaveLength(0);
    });

    test("a start whose lease is closed while it waits for the earlier session's stop never reaches native", async () => {
      const t = setup();
      const a = t.open("S1", "call_A", 1);
      void t.queue.start(a);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      t.queue.close(a);
      const aStop = t.queue.stop(a);
      await settle();
      t.calls[1]?.reject(new Error("native")); // uncertain: B's start will first re-check quiescence
      await aStop;
      const b = t.open("S1", "call_B", 2);
      const bStart = result(t.queue.start(b));
      await settle();
      expect(t.calls[2]).toMatchObject({ op: "stop" });
      t.queue.close(b);
      t.calls[2]?.resolve(STOPPED);
      await settle();
      expect(bStart.current).toEqual({ status: "stale" });
      expect(t.calls.filter((call) => call.op === "start")).toHaveLength(1);
    });

    test("a failed route change is reported as failed and keeps the lease", async () => {
      const t = setup();
      const lease = t.open();
      void t.queue.start(lease);
      await settle();
      t.calls[0]?.resolve(STARTED);
      await settle();
      const route = result(t.queue.setRoute(lease, "speaker" as AudioRoute));
      await settle();
      t.calls[1]?.reject(new Error("route"));
      await settle();
      expect(route.current).toEqual({ status: "failed" });
      expect(t.queue.isCurrent(lease)).toBe(true);
    });
  });
});
