import { Resource, type ResourceSpec } from "../src/sync/resource";
import { RevisionResource, type RevisionSpec } from "../src/sync/revisionResource";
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

/** The generic revision case (design addendum, R1-R6): the server state carries a revision, and order is decided by it. */
interface Revised extends Settings {
  rev: number;
}
function revisionHarness(initial: Revised, schedule?: ResourceSpec<Revised, Settings>["schedule"], extra: Partial<RevisionSpec<Revised, Settings>> = {}) {
  const reads: ReturnType<typeof deferred<Revised>>[] = [];
  const writes: { values: Partial<Settings>; answer: ReturnType<typeof deferred<Revised>> }[] = [];
  const resource = new RevisionResource<Revised, Settings>({
    read: () => (reads.push(deferred<Revised>()), reads.at(-1)!.promise),
    write: (values) => (writes.push({ values, answer: deferred<Revised>() }), writes.at(-1)!.answer.promise),
    fields: { a: (s) => s.a, b: (s) => s.b, q: (s) => s.q },
    same: (x, y) => x.rev === y.rev,
    revision: (s) => s.rev,
    isAmbiguous: (failure) => failure === NETWORK,
    describe: () => "failed",
    ...(schedule === undefined ? {} : { schedule }),
    ...extra,
  });
  const ready = async () => {
    const loading = resource.refresh();
    reads[0]!.resolve(initial);
    await loading;
  };
  return { resource, reads, writes, ready };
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

  it("after an ambiguous write the pending write goes out at once; a read sent after the failure at >= revision clears it (D-111, revision case)", async () => {
    const timers: { delay: number }[] = [];
    const t = revisionHarness({ a: 0, b: 0, q: null, rev: 1 }, (run, delay) => (timers.push({ delay }), () => undefined));
    await t.ready();
    t.resource.intend("a", 1);
    t.resource.intend("a", 2); // newer than the request in flight
    t.writes[0]!.answer.reject(NETWORK);
    await settle();
    expect(t.writes.map((write) => write.values)).toEqual([{ a: 1 }, { a: 2 }]); // at first settlement one write becomes two
    expect(t.reads).toHaveLength(2); // the verification read goes out at once beside the write
    expect(timers.map((timer) => timer.delay)).not.toContain(VERIFY_WAIT_MS); // nothing waits for a read or a timer
    t.reads[1]!.resolve({ a: 1, b: 0, q: null, rev: 2 }); // sent after the failure: it clears the doubt
    await settle();
    expect(t.resource.getSnapshot()).toMatchObject({ confirmed: { a: 1, rev: 2 }, checking: false });
    t.writes[1]!.answer.resolve({ a: 2, b: 0, q: null, rev: 3 });
    await settle();
    expect(t.reads).toHaveLength(2); // two reads in all: no third read follows
    expect(t.resource.getSnapshot()).toMatchObject({ confirmed: { a: 2, b: 0, q: null, rev: 3 }, checking: false });
  });

  it("an answer with a lower revision never replaces the confirmed state and never clears the doubt", async () => {
    const t = revisionHarness({ a: 0, b: 0, q: null, rev: 5 });
    await t.ready();
    t.resource.intend("a", 1);
    t.writes[0]!.answer.reject(NETWORK);
    await settle();
    t.reads[1]!.resolve({ a: 9, b: 0, q: null, rev: 4 });
    await settle();
    expect(t.resource.getSnapshot()).toMatchObject({ confirmed: { a: 0, rev: 5 }, checking: true });
  });

  it("a read overtaken by another confirmation is repeated at once, three times in a row, and then backs off", async () => {
    const OVERTAKEN = new Error("overtaken");
    const timers: { delay: number; run: () => void }[] = [];
    const t = revisionHarness({ a: 0, b: 0, q: null, rev: 1 }, (run, delay) => (timers.push({ delay, run }), () => undefined), {
      isSuperseded: (failure) => failure === OVERTAKEN,
    });
    await t.ready();
    t.resource.doubt(); // a fresh read is owed
    await settle();
    expect(t.reads).toHaveLength(2);
    for (const expected of [3, 4, 5]) {
      t.reads.at(-1)!.reject(OVERTAKEN);
      await settle();
      expect(t.reads).toHaveLength(expected); // the next read starts with no timer
    }
    expect(timers).toHaveLength(0);
    t.reads.at(-1)!.reject(OVERTAKEN); // the fourth in a row is a real failure
    await settle();
    expect(t.reads).toHaveLength(5);
    expect(timers.map((timer) => timer.delay)).toEqual([1000]);
    timers[0]!.run();
    await settle();
    expect(t.reads).toHaveLength(6);
  });

  describe("revision resource guards (mutation evidence for slice 3b-i)", () => {
    const at = (a: number, rev: number): Revised => ({ a, b: 0, q: null, rev });
    const enablesWait: Partial<RevisionSpec<Revised, Settings>> = { waitsForOffers: (_field, value) => value === 1 };

    it("an offered state applies only with a higher revision: a lower or an equal one is ignored", async () => {
      const t = revisionHarness(at(0, 5));
      await t.ready();
      t.resource.offer(at(9, 4));
      t.resource.offer(at(9, 5));
      expect(t.resource.getSnapshot().confirmed).toEqual(at(0, 5));
      t.resource.offer(at(9, 6));
      expect(t.resource.getSnapshot().confirmed).toEqual(at(9, 6));
    });

    it("a write reply with a lower revision never replaces the confirmed state", async () => {
      const t = revisionHarness(at(0, 5));
      await t.ready();
      t.resource.intend("a", 1);
      t.writes[0]!.answer.resolve(at(1, 4));
      await settle();
      expect(t.resource.getSnapshot().confirmed).toEqual(at(0, 5));
    });

    it("a read that started before a doubt cannot clear it", async () => {
      const t = revisionHarness(at(0, 1));
      await t.ready();
      const old = t.resource.refresh(); // read A in flight
      t.resource.doubt(); // raised after A started: a verifying read B goes out
      await settle();
      expect(t.reads).toHaveLength(3);
      t.reads[1]!.resolve(at(0, 1));
      await old;
      expect(t.resource.getSnapshot().checking).toBe(true);
      t.reads[2]!.resolve(at(0, 1));
      await settle();
      expect(t.resource.getSnapshot().checking).toBe(false);
    });

    it("a verifying read answering below the confirmed revision waits for the backoff timer before the next read (F-T-028-1705)", async () => {
      const timers: { delay: number; run: () => void }[] = [];
      const t = revisionHarness(at(0, 5), (run, delay) => (timers.push({ delay, run }), () => undefined));
      await t.ready();
      t.resource.doubt();
      await settle();
      expect(t.reads).toHaveLength(2);
      t.reads[1]!.resolve(at(0, 4)); // below the confirmed revision: it cannot verify anything
      await settle();
      expect(t.reads).toHaveLength(2); // not repeated at once
      expect(timers.map((timer) => timer.delay)).toEqual([1000]);
      expect(t.resource.getSnapshot().checking).toBe(true);
      timers[0]!.run();
      await settle();
      expect(t.reads).toHaveLength(3);
    });

    it("an enable waits while an offer from elsewhere is unresolved; a turn-off never does", async () => {
      const enable = revisionHarness(at(0, 1), undefined, enablesWait);
      await enable.ready();
      enable.resource.setUnresolved({ total: 1, foreign: 1 });
      enable.resource.intend("a", 1);
      expect(enable.writes).toHaveLength(0);
      enable.resource.setUnresolved({ total: 0, foreign: 0 });
      expect(enable.writes).toHaveLength(1);

      const turnOff = revisionHarness(at(1, 1), undefined, enablesWait);
      await turnOff.ready();
      turnOff.resource.setUnresolved({ total: 1, foreign: 1 });
      turnOff.resource.intend("a", 0);
      expect(turnOff.writes).toHaveLength(1);
    });

    it("a detached resource starts no verification read while its write is in flight, and none once the write settles", async () => {
      const t = revisionHarness(at(0, 1));
      await t.ready();
      t.resource.intend("a", 1);
      t.resource.detach();
      t.resource.doubt();
      await settle();
      expect(t.reads).toHaveLength(1);
      t.writes[0]!.answer.resolve(at(1, 2));
      await settle();
      expect(t.reads).toHaveLength(1); // owed until a view is back
      t.resource.attach();
      await settle();
      expect(t.reads).toHaveLength(2);
    });

    describe("an equal newer intent against an unconfirmed reply", () => {
      function repliedHarness() {
        const sent: Partial<Settings>[] = [];
        const holder: { resource?: RevisionResource<Revised, Settings> } = {};
        const t = revisionHarness(at(0, 1), undefined, {
          write: async (values) => {
            sent.push(values);
            holder.resource!.noteReply({ a: values.a! }); // the reply says what I asked for, unconfirmed
            return null;
          },
        });
        holder.resource = t.resource;
        return { t, sent };
      }

      it("is retired against the reply when nothing is in doubt", async () => {
        const { t, sent } = repliedHarness();
        await t.ready();
        t.resource.intend("a", 1);
        await settle();
        t.resource.intend("a", 1);
        await settle();
        expect(sent).toEqual([{ a: 1 }]);
      });

      it("is sent again while an offer from elsewhere is unresolved", async () => {
        const { t, sent } = repliedHarness();
        await t.ready();
        t.resource.intend("a", 1);
        await settle();
        t.resource.setUnresolved({ total: 1, foreign: 1 });
        t.resource.intend("a", 1);
        await settle();
        expect(sent).toEqual([{ a: 1 }, { a: 1 }]);
      });
    });
  });
});
