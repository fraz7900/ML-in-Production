import { Resource, type ResourceSpec } from "../src/sync/resource";
import { deferred } from "../test-support/storageFakes";

/** The generic per-field state machine (design sections 2 and 4), with a plain object as the server state. */
interface Settings {
  a: number;
  b: number;
  q: string | null;
}
const NETWORK = new Error("network");
const VERIFY_WAIT_MS = 5000; // design section 2 rule 3 (SIGN_OUT_DRAIN_MS)
const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

function harness(initial: Settings, extra: Partial<ResourceSpec<Settings, Settings>> = {}) {
  const reads: ReturnType<typeof deferred<Settings>>[] = [];
  const writes: { values: Partial<Settings>; answer: ReturnType<typeof deferred<Settings>> }[] = [];
  const project = { a: jest.fn((s: Settings) => s.a), b: jest.fn((s: Settings) => s.b), q: jest.fn((s: Settings) => s.q) };
  const resource = new Resource<Settings, Settings>({
    read: () => (reads.push(deferred<Settings>()), reads.at(-1)!.promise),
    write: (values) => (writes.push({ values, answer: deferred<Settings>() }), writes.at(-1)!.answer.promise),
    fields: project,
    same: (x, y) => x.a === y.a && x.b === y.b && x.q === y.q,
    isAmbiguous: (failure) => failure === NETWORK,
    describe: () => "failed",
    ...extra,
  });
  const ready = async () => {
    const loading = resource.refresh();
    reads[0]!.resolve(initial);
    await loading;
  };
  return { resource, reads, writes, project, ready };
}

describe("Resource", () => {
  it("compares an intent with the confirmed value only at idle dispatch, never while a write is in flight (F-T-018-306)", async () => {
    const t = harness({ a: 0, b: 0, q: null });
    await t.ready();
    t.resource.intend("a", 1);
    expect(t.project.a).toHaveBeenCalledTimes(1); // the idle dispatch compared once, then sent
    t.resource.intend("a", 0); // equal to the OLD confirmation while a write is in flight
    expect(t.project.a).toHaveBeenCalledTimes(1); // not compared, not retired
    t.writes[0]!.answer.resolve({ a: 1, b: 0, q: null });
    await settle();
    expect(t.writes.map((write) => write.values)).toEqual([{ a: 1 }, { a: 0 }]); // the reversal is sent
  });

  it("keeps an explicit null intent as a value and sends it after the older write confirms (F-T-018-13)", async () => {
    const t = harness({ a: 0, b: 0, q: null });
    await t.ready();
    t.resource.intend("q", "Q1");
    t.resource.intend("q", null); // back to null before the reply
    t.writes[0]!.answer.resolve({ a: 0, b: 0, q: "Q1" });
    await settle();
    expect(t.writes.map((write) => write.values)).toEqual([{ q: "Q1" }, { q: null }]);
  });

  it("sends every pending field together once the request in flight settles, and retires only the generations it sent", async () => {
    const t = harness({ a: 0, b: 0, q: null });
    await t.ready();
    t.resource.intend("a", 1);
    t.resource.intend("b", 2);
    t.resource.intend("q", "Q");
    t.resource.intend("a", 3); // a newer entry for the field in flight
    t.writes[0]!.answer.resolve({ a: 1, b: 0, q: null });
    await settle();
    expect(t.writes[1]!.values).toEqual({ a: 3, b: 2, q: "Q" });
    expect(t.resource.getSnapshot().desired).toEqual({ a: 3, b: 2, q: "Q" });
    t.writes[1]!.answer.resolve({ a: 3, b: 2, q: "Q" });
    await settle();
    expect(t.resource.getSnapshot().desired).toEqual({});
  });

  it("retries a failed verification read after 1 s, doubling to 30 s, while pending writes go on; detaching keeps the backoff (F-T-023-1)", async () => {
    const delays: number[] = [];
    let fire: () => void = () => undefined;
    const cancel = jest.fn();
    const t = harness({ a: 0, b: 0, q: null }, { schedule: (run, delay) => (delays.push(delay), delay !== VERIFY_WAIT_MS && (fire = run), cancel) });
    await t.ready();
    t.resource.intend("a", 1);
    t.writes[0]!.answer.reject(NETWORK); // ambiguous: uncertain until a read is accepted
    await settle();
    for (let attempt = 1; attempt <= 7; attempt += 1) {
      t.reads[attempt]!.reject(NETWORK);
      await settle();
      expect(t.resource.getSnapshot().checking).toBe(true);
      fire();
      await settle();
    }
    t.reads[8]!.reject(NETWORK); // one more failure: a timer is pending
    await settle();
    expect(delays.filter((delay) => delay !== VERIFY_WAIT_MS)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
    t.resource.detach(); // detaching does not cancel the timer, and an idle detached resource starts nothing when it fires
    fire();
    await settle();
    expect(t.reads).toHaveLength(9);
    t.resource.attach(); // attached again: the owed verification goes out
    await settle();
    expect(t.reads).toHaveLength(10);
  });

  it("a verification read that never answers holds a pending write for 5 s only; the late answer is discarded and one fresh read follows (consult choice 2)", async () => {
    const timers: { run: () => void; delay: number }[] = [];
    const t = harness({ a: 0, b: 0, q: null }, { schedule: (run, delay) => (timers.push({ run, delay }), () => undefined) });
    await t.ready();
    t.resource.intend("a", 1);
    t.resource.intend("a", 2); // newer than the request in flight
    t.writes[0]!.answer.reject(NETWORK);
    await settle();
    expect(t.reads).toHaveLength(2); // the verification read is sent first and never answers
    expect(t.writes).toHaveLength(1);
    timers.find((timer) => timer.delay === VERIFY_WAIT_MS)!.run();
    await settle();
    expect(t.writes.map((write) => write.values)).toEqual([{ a: 1 }, { a: 2 }]);
    t.reads[1]!.resolve({ a: 0, b: 0, q: null }); // the late answer: it crossed a write
    await settle();
    expect(t.resource.getSnapshot().confirmed).toEqual({ a: 0, b: 0, q: null });
    t.writes[1]!.answer.resolve({ a: 2, b: 0, q: null });
    await settle();
    expect(t.reads).toHaveLength(3); // exactly one fresh read follows the write
    t.reads[2]!.resolve({ a: 2, b: 0, q: null });
    await settle();
    expect(t.resource.getSnapshot()).toMatchObject({ confirmed: { a: 2, b: 0, q: null }, checking: false });
    expect(t.reads).toHaveLength(3);
  });
});
