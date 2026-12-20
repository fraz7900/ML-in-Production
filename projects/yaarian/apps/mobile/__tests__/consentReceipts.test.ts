// T-028 slice 3b (D-106, D-111): receipt-confirmed consent. An offer (from a GET, a PUT reply or an event) is only
// received; the value applies after its own POST succeeds and matches. These are the new tests D-111 lists.
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CONFIRM_TIMEOUT_MS } from "../src/sync/confirmQueue";
import { ConsentSync, consentSyncFor } from "../src/viewmodel/consentSync";
import { ConsentSyncV2 } from "../src/viewmodel/consentSyncV2";
import { FRIENDSHIP } from "../test-support/fixtures";
import { manualSchedule, routedClient, signedInApp } from "../test-support/scopeHarness";
import { ReceiptServer, loadedHarness, receiptApi, receiptHarness, state, tick, type ReceiptHarness } from "../test-support/receiptHarness";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
const mockSecureSet = jest.fn();
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: (...args: unknown[]) => mockSecureSet(...args), deleteItemAsync: jest.fn() }));
jest.mock("../src/hooks/useLoader", () => ({ useLoader: jest.fn(), messageFor: () => "failed" }));

const offline = () => new ApiError("network", 0);
const pending = (t: ReceiptHarness) => t.posts.filter((post) => !post.settled);
const snap = (t: ReceiptHarness) => t.sync.getSnapshot();
const MUTUAL_NOTE = "you can both call";

/** A warmed viewer with mine on and mutual false, confirmed three times: X at revision 3 (the addendum's schedule). */
async function xAtThree(options: Parameters<typeof loadedHarness>[1] = {}) {
  const t = await loadedHarness(state(false), options);
  t.event(state(true, true)); // a mutual period the viewer received...
  await tick();
  t.event(state(true, false)); // ...and the friend's silent revoke, received too
  await tick();
  expect(t.server.revision).toBe(3);
  return t;
}

describe("an offer applies only after its own successful confirmation", () => {
  it("uncontested event waits for exactly one POST and no GET", async () => {
    const t = await loadedHarness(state(false));
    const posts = t.posts.length;
    t.hold();
    t.event(state(true, true));
    expect(snap(t)).toMatchObject({ server: state(false), checking: true, view: { note: null, canCall: false } }); // no mutual UI before success
    expect(pending(t)).toHaveLength(1);
    pending(t)[0]!.confirm();
    await tick();
    expect(snap(t)).toMatchObject({ server: state(true, true), checking: false, view: { note: MUTUAL_NOTE, canCall: true } }); // and enabled after Y
    expect(t.gets).toHaveLength(1);
    expect(t.posts).toHaveLength(posts + 1);
  });

  it("GET and PUT offers wait for their own confirmations", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    const refreshing = t.sync.load();
    t.gets[1]!.answer.resolve(state(true, true));
    await tick();
    expect(snap(t)).toMatchObject({ server: state(false), view: { note: null, canCall: false } });
    pending(t)[0]!.confirm();
    await refreshing;
    expect(snap(t)).toMatchObject({ server: state(true, true), view: { note: MUTUAL_NOTE, canCall: true } });
    t.sync.flip(false);
    await tick();
    t.puts[0]!.answer.resolve(state(false));
    await tick();
    expect(snap(t).server).toEqual(state(true, true)); // the PUT's reply is only an offer so far
    pending(t)[0]!.confirm();
    await tick();
    expect(snap(t)).toMatchObject({ server: state(false), checking: false });
  });

  it.each([true, false])("same receipt echo confirms once in either order (reply first = %s)", async (replyFirst) => {
    const t = await loadedHarness(state(false));
    const posts = t.posts.length;
    t.sync.flip(true);
    await tick();
    const echo = t.server.issue(state(true, false));
    if (replyFirst) t.puts[0]!.answer.resolve(echo);
    t.event(echo);
    if (!replyFirst) t.puts[0]!.answer.resolve(echo);
    await tick();
    expect(t.posts).toHaveLength(posts + 1);
    expect(t.posts.at(-1)!.receipt).toBe(echo.receipt);
    expect(snap(t)).toMatchObject({ server: state(true, false), checking: false });
  });

  it("two offers at one base cannot both apply", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    t.event(state(true, true));
    t.event(state(true, false));
    pending(t)[0]!.confirm();
    await tick();
    expect(snap(t).server).toEqual(state(true, true));
    pending(t)[0]!.confirm(); // the second offer names the base the first just replaced
    await tick();
    expect(t.posts.at(-1)!.error).toMatchObject({ code: "conflict" });
    expect(snap(t)).toMatchObject({ server: state(true, true), checking: true }); // not X: one recovery read decides
    expect(t.gets).toHaveLength(2);
    t.release();
    t.gets[1]!.answer.resolve(state(true, false));
    await tick();
    expect(snap(t)).toMatchObject({ server: state(true, false), checking: false });
  });
});

describe("lost confirmations recover from the server", () => {
  it("lost POST before commit recovers X at 3", async () => {
    const t = await xAtThree();
    t.hold();
    t.event(state(true, true)); // the friend enables: Y
    pending(t)[0]!.fail(offline()); // the POST never reaches the server
    await tick();
    expect(t.server.revision).toBe(3); // nothing was recorded for Y
    t.release();
    t.gets[1]!.answer.resolve(state(true, false)); // the friend revoked silently
    await tick();
    expect(t.server.revision).toBe(3); // the read shows X at the same number: the gap reveals nothing
    expect(snap(t)).toMatchObject({ server: state(true, false), checking: false });
  });

  it("lost reply after commit recovers X at 5", async () => {
    const t = await xAtThree();
    t.hold();
    t.event(state(true, true));
    pending(t)[0]!.commit(); // Y is recorded as revision 4, but the reply is lost
    pending(t)[0]!.fail(offline());
    await tick();
    expect(t.server.revision).toBe(4);
    t.release();
    t.gets[1]!.answer.resolve(state(true, false));
    await tick();
    expect(t.server.revision).toBe(5); // the viewer did receive Y, so the next read is a new number
    expect(snap(t)).toMatchObject({ server: state(true, false), checking: false });
  });

  // F-T-028-1812: the first version of this test never committed the OFF. The ON POST that is given up on raises the
  // recovery read, which covers (and discards) the OFF queued behind it, so the "pending()[0].confirm()" below the timeout
  // was the stalled ON POST itself and the server stayed at revision 2; the OFF assertions passed against the initial
  // cached OFF. Now the recovery GET carries the server's OFF and its own POST commits it as revision 3.
  it("delayed lower success loses to higher OFF", async () => {
    const clock = manualSchedule();
    const t = await loadedHarness(state(false), { schedule: clock.schedule });
    t.hold();
    t.event(state(true));
    const slow = pending(t)[0]!;
    slow.commit(); // ON is revision 2; its reply is delayed
    t.event(state(false)); // OFF issued afterwards, queued behind the ON POST
    clock.fire(CONFIRM_TIMEOUT_MS); // the ON POST is given up on; the recovery read covers the queued OFF
    await tick();
    expect(t.gets).toHaveLength(2);
    t.gets[1]!.answer.resolve(state(false)); // the server's OFF, issued after the ON committed
    await tick();
    const off = pending(t).find((post) => post !== slow)!;
    expect(off.confirm()).toBe(3); // OFF is revision 3
    await tick();
    expect(t.server.revision).toBe(3);
    expect(snap(t)).toMatchObject({ server: state(false), checking: false });
    slow.reply(); // the late ON success (revision 2) arrives
    await tick();
    expect(snap(t)).toMatchObject({ server: state(false), checking: false });
    expect(t.server.confirmed).toMatchObject({ mine: false }); // and the server still holds the OFF
  });

  it("equal OFF invalidates old ON", async () => {
    const t = await loadedHarness(state(false));
    const old = t.server.issue(state(true, true)); // an ON offer issued first and delivered late
    t.event(state(false)); // an equal OFF is confirmed first (revision stays, generation rotates)
    t.event(old);
    await tick();
    expect(t.posts.at(-1)!.error).toMatchObject({ code: "conflict" });
    expect(snap(t).view).toMatchObject({ note: null, canCall: false }); // the old ON never shows
    t.gets[1]!.answer.resolve(state(false));
    await tick();
    expect(snap(t)).toMatchObject({ server: state(false), checking: false });
  });

  it("distinct stale echo conflicts", async () => {
    const t = await loadedHarness(state(false));
    const stale = t.server.issue(state(true));
    t.event(state(false)); // a confirmed change moves the base on
    await tick();
    t.event(stale);
    await tick();
    expect(t.posts.at(-1)!.error).toMatchObject({ code: "conflict", status: 409 });
    expect(t.gets).toHaveLength(2);
  });

  it("expiry and conflict coalesce", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    const first = t.event(state(true, true));
    t.event(state(true, false));
    t.event(state(false));
    t.server.expire(first);
    pending(t)[0]!.confirm(); // receipt_expired
    await tick();
    expect(t.posts[1]!.error).toMatchObject({ code: "receipt_expired", status: 410 });
    expect(t.gets).toHaveLength(2); // one recovery read covers the queued offers too
    expect(pending(t)).toHaveLength(0);
  });

  it("failed recovery backs off", async () => {
    const delays: number[] = [];
    let fire: () => void = () => undefined;
    const t = await loadedHarness(state(false), { schedule: (run, delay) => (delays.push(delay), delay !== CONFIRM_TIMEOUT_MS && (fire = run), () => undefined) });
    t.hold();
    t.event(state(true));
    pending(t)[0]!.fail(offline());
    await tick();
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      t.gets[attempt]!.answer.reject(offline());
      await tick();
      fire();
      await tick();
    }
    expect(delays.filter((delay) => delay !== CONFIRM_TIMEOUT_MS)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
    expect(t.gets).toHaveLength(10);
  });

  it("successful PUT is never retried for confirmation loss", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    t.sync.flip(true);
    await tick();
    t.puts[0]!.answer.resolve(state(true));
    await tick();
    pending(t)[0]!.fail(offline()); // the reply's confirmation is lost
    await tick();
    expect(t.puts).toHaveLength(1); // the PUT is not replayed: only a fresh read recovers
    expect(t.gets).toHaveLength(2);
    t.release();
    t.gets[1]!.answer.resolve(state(true));
    await tick();
    expect(t.puts).toHaveLength(1);
    expect(snap(t)).toMatchObject({ server: state(true), checking: false });
  });
});

describe("revision order and recovery timing (mutation evidence for slice 3b)", () => {
  /** A viewer whose server answers the offers in the test: GET returns the next offer, confirm returns the next revision. */
  function scripted(revisions: number[]) {
    let receipts = 0;
    const offer = (value: ReturnType<typeof state>) => ({ ...value, receipt: `cr1_${(receipts += 1).toString().padStart(341, "A")}A` });
    const api = {
      getCallConsentOffer: jest.fn(async () => offer(state(false))),
      setCallConsentOffer: jest.fn(),
      confirmCallConsent: jest.fn(async () => ({ revision: revisions.shift()! })),
    };
    const sync = new ConsentSyncV2(api as never, FRIENDSHIP);
    return { sync, offer };
  }

  it("a confirmation with a lower or an equal revision never replaces a higher confirmed state", async () => {
    const t = scripted([5, 4, 5]);
    await t.sync.load(); // OFF confirmed at revision 5
    t.sync.onEvent(t.offer(state(true, true)) as never); // confirmed at revision 4: late, lower
    await tick();
    t.sync.onEvent(t.offer(state(true, false)) as never); // confirmed at revision 5: equal, a different projection
    await tick();
    expect(t.sync.getSnapshot()).toMatchObject({ server: state(false), checking: false });
  });

  it("a read that started before a doubt cannot clear it", async () => {
    const t = await loadedHarness(state(false));
    const loading = t.sync.load(); // read A starts and waits for its GET
    t.sync.flip(true);
    await tick();
    t.puts[0]!.answer.reject(offline()); // the enable may or may not have been applied: doubt raised AFTER read A started
    await tick();
    expect(t.gets).toHaveLength(3); // a verifying read B starts
    t.gets[1]!.answer.resolve(state(false)); // read A answers late, confirmed
    await loading;
    await tick();
    expect(snap(t).checking).toBe(true); // A could not verify the write
    t.gets[2]!.answer.resolve(state(true)); // B's receipt was issued before A's confirmation moved the base: it conflicts
    await tick();
    expect(t.gets).toHaveLength(4);
    t.gets[3]!.answer.resolve(state(true));
    await tick();
    expect(snap(t)).toMatchObject({ server: state(true), checking: false });
  });

  it("a recovery read whose own confirmation conflicts is repeated at once, not after a backoff", async () => {
    const t = await loadedHarness(state(false));
    const stale = t.server.issue(state(true, true));
    t.server.confirm(t.server.issue(state(true)).receipt); // another session confirms first: the event's base is stale
    t.event(stale);
    await tick();
    expect(t.gets).toHaveLength(2); // its conflict owes one recovery read
    t.hold();
    t.gets[1]!.answer.resolve(state(true));
    await tick();
    t.server.confirm(t.server.issue(state(true, true)).receipt); // and the base moves on again before the read's POST
    pending(t)[0]!.confirm(); // the recovery read's receipt conflicts too
    await tick();
    expect(t.gets).toHaveLength(3); // repeated at once: no timer
  });

  it("a read whose own confirmation conflicts is repeated at once, with no backoff", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    const refreshing = t.sync.load();
    t.gets[1]!.answer.resolve(state(true)); // issued at the current base
    await tick();
    t.server.confirm(t.server.issue(state(true, true)).receipt); // another session confirms first: the base moves on
    pending(t)[0]!.confirm(); // this read's receipt conflicts
    await tick();
    expect(t.gets).toHaveLength(3); // the fresh read started with no timer
    t.release();
    t.gets[2]!.answer.resolve(state(true, true));
    await refreshing;
    await tick();
    expect(snap(t)).toMatchObject({ server: state(true, true), checking: false });
  });
});

describe("sessions, detach and the end of the scope", () => {
  it("two sessions converge after one conflict", async () => {
    const server = new ReceiptServer();
    const a = receiptHarness({ server });
    const b = receiptHarness({ server });
    const loads = [a.sync.load(), b.sync.load()];
    a.gets[0]!.answer.resolve(state(true));
    b.gets[0]!.answer.resolve(state(true)); // the same base: only one session's receipt can win
    await tick();
    await tick();
    expect(b.posts.at(-1)!.error).toMatchObject({ code: "conflict" });
    b.gets[1]!.answer.resolve(state(true)); // the loser's fresh read
    await Promise.all(loads);
    await tick();
    expect(snap(a)).toMatchObject({ server: state(true), checking: false });
    expect(snap(b)).toMatchObject({ server: state(true), checking: false });
    expect(server.revision).toBe(1); // the equal projection kept the number
  });

  it("pending OFF bypasses a hung POST", async () => {
    const t = await loadedHarness(state(true, true));
    t.hold();
    t.event(state(true, true)); // an offer whose POST never answers
    t.sync.flip(false);
    expect(t.puts.map((put) => put.enabled)).toEqual([false]); // sent at once: no wait for the POST or any timer
  });

  it("detached offers resync once on attach", async () => {
    const t = await loadedHarness(state(false));
    t.sync.dispose();
    const posts = t.posts.length;
    t.event(state(true, true));
    t.event(state(false));
    t.event(state(true));
    await tick();
    expect(t.posts).toHaveLength(posts); // no detached POST
    expect(t.gets).toHaveLength(1);
    t.sync.attach();
    await tick();
    expect(t.gets).toHaveLength(2); // one fresh read, however many offers were owed
    t.gets[1]!.answer.resolve(state(true));
    await tick();
    expect(snap(t)).toMatchObject({ server: state(true), checking: false });
  });

  it("401 closes, 404 retires, late callbacks stay inert", async () => {
    const wire = routedClient();
    const app = await signedInApp(wire.client, { consentProtocol: 2 });
    const server = new ReceiptServer();
    const sync = consentSyncFor(app.scope(), FRIENDSHIP)!;
    const loading = sync.load();
    wire.reply(wire.gets()[0]!, server.issue(state(false)));
    await tick();
    wire.unauthorized(wire.posts()[0]!); // a 401 on the confirmation closes the scope
    await loading;
    await tick();
    expect(app.scope().state).toBe("closed");
    expect(wire.gets()).toHaveLength(1);
    expect(wire.posts()).toHaveLength(1);

    const t = await loadedHarness(state(false));
    t.hold();
    t.event(state(true));
    pending(t)[0]!.fail(new ApiError("not_found", 404)); // 404 retires the resource: nothing is requested again
    await tick();
    t.sync.flip(true);
    t.sync.load().catch(() => undefined);
    t.event(state(false));
    await tick();
    expect(t.gets).toHaveLength(1);
    expect(t.puts).toHaveLength(0);
    expect(pending(t)).toHaveLength(0);
    const before = snap(t);
    t.sync.close(); // a closed scope ignores late callbacks
    expect(snap(t)).toEqual(before);
  });

  it("reconnect and foreground recover dropped events", async () => {
    const fake = receiptApi();
    const scope = new SessionScope({ api: fake.offerApi as never, bus: new EventBus(), consentProtocol: 2 });
    const sync = consentSyncFor(scope, FRIENDSHIP)!;
    const loading = sync.load();
    fake.gets[0]!.answer.resolve(state(false));
    await loading;
    sync.attach();
    scope.resync(); // the socket re-opened, or the app came back to the foreground: an event may have been dropped
    await tick();
    expect(fake.gets).toHaveLength(2);
    fake.gets[1]!.answer.resolve(state(true, true));
    await tick();
    expect(sync.getSnapshot()).toMatchObject({ server: state(true, true), checking: false });
    sync.dispose();
    scope.resync(); // detached and idle: no request until a view is back
    await tick();
    expect(fake.gets).toHaveLength(2);
    sync.attach();
    await tick();
    expect(fake.gets).toHaveLength(3);
  });

  it("a restart starts with no stored receipts and persists none", async () => {
    const first = await loadedHarness(state(false));
    first.hold();
    const old = first.event(state(true, true));
    first.sync.close(); // the app restarts with that receipt unconfirmed
    const second = receiptHarness();
    const loading = second.sync.load();
    second.gets[0]!.answer.resolve(state(false));
    await loading;
    expect(second.posts.map((post) => post.receipt)).not.toContain(old.receipt); // nothing carried the old receipt over
    expect(second.posts).toHaveLength(1); // only the new process's own read is confirmed
    expect(mockSecureSet.mock.calls.flat().join("")).not.toContain("cr1_"); // and no receipt was ever stored
  });
});

describe("the sign-out drain and a run of read conflicts (F-T-028-1704, F-T-028-1702)", () => {
  it("the sign-out drain starts no queued confirmation", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    t.event(state(true, false)); // its POST is in flight
    const second = t.event(state(false, false)); // queued behind it
    const finishing = t.sync.finish();
    t.posts.at(-1)!.confirm(); // the POST in flight settles during the drain
    await tick();
    await tick();
    await finishing;
    expect(t.posts.map((post) => post.receipt)).not.toContain(second.receipt);
    expect(t.gets).toHaveLength(1); // and no read starts
  });

  // F-T-028-1808: this test pinned four immediate repeats, an artifact of the failed read raising the doubt and starting
  // the next read BEFORE its own failure was counted; the design says "at most three times in a row" (SUPERSEDED_LIMIT 3),
  // so the assertion was wrong, not the finding.
  it("a recovery read whose confirmation always conflicts: the refresh and three immediate repeats, then one 1 s timer", async () => {
    const timers: { delay: number }[] = [];
    const t = await loadedHarness(state(false), { schedule: (_run, delay) => (timers.push({ delay }), () => undefined) });
    t.server.confirm = () => {
      throw new ApiError("conflict", 409); // another session keeps confirming first
    };
    t.sync.resync(); // an explicit refresh: GET 2
    const answered = new Set<unknown>();
    for (let round = 0; round < 12; round += 1) {
      for (const get of t.gets.filter((item) => !answered.has(item))) {
        answered.add(get);
        get.answer.resolve(state(false));
      }
      await tick();
      await tick();
    }
    const backoffs = timers.filter((timer) => timer.delay !== CONFIRM_TIMEOUT_MS).map((timer) => timer.delay);
    expect({ gets: t.gets.length, posts: t.posts.length, backoffs }).toEqual({ gets: 5, posts: 5, backoffs: [1000] }); // counts include the initial load
  });
});

describe("a resource with no view starts no confirmation (F-T-028-1701, D-053)", () => {
  it("P1 a queued event offer is not POSTed after the view detaches; it becomes one owed read, done on attach", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    const first = t.event(state(true, false)); // its POST is in flight
    const second = t.event(state(false, false)); // queued behind it
    await tick();
    expect(t.posts.map((post) => post.receipt)).toEqual([expect.any(String), first.receipt]);
    t.sync.dispose(); // no view, nothing pending to write
    t.posts.at(-1)!.confirm(); // the POST already in flight settles while detached
    await tick();
    await tick();
    expect(t.posts.map((post) => post.receipt)).not.toContain(second.receipt); // no detached POST for the queued offer
    expect(t.gets).toHaveLength(1); // and no idle read either
    t.sync.attach();
    await tick();
    expect(t.gets).toHaveLength(2); // one owed fresh read, done on attach
    expect(t.posts.map((post) => post.receipt)).not.toContain(second.receipt); // the read decides: the queued offer is never confirmed
  });

  it("my own PUT reply, queued behind an offer from elsewhere, is still confirmed while detached", async () => {
    const t = await loadedHarness(state(true));
    t.hold();
    t.event(state(true, true)); // an offer from elsewhere: its POST is in flight
    t.sync.flip(false); // a turn-off never waits for it
    await tick();
    const reply = t.puts[0]!.answer;
    t.sync.dispose();
    reply.resolve(state(false)); // the PUT's reply queues behind the event's POST
    await tick();
    t.posts.at(-1)!.confirm();
    await tick();
    await tick();
    expect(t.posts).toHaveLength(3); // the initial load, the event, and the reply: confirmed with no view
  });
});

describe("the v2 opt-in is explicit; v1 stays the default", () => {
  it("a scope hands out the v1 sync unless it was opened with consentProtocol 2", () => {
    const api = { getCallConsent: jest.fn(), setCallConsent: jest.fn() } as never;
    expect(consentSyncFor(new SessionScope({ api, bus: new EventBus() }), FRIENDSHIP)).toBeInstanceOf(ConsentSync);
    expect(consentSyncFor(new SessionScope({ api, bus: new EventBus(), consentProtocol: 2 }), FRIENDSHIP)).toBeInstanceOf(ConsentSyncV2);
  });

  it("a v2 sync ignores a v1 consent event (no silent downgrade)", async () => {
    const t = await loadedHarness(state(false));
    const bus = new EventBus();
    const scope = new SessionScope({ api: t.offerApi as never, bus, consentProtocol: 2 });
    const sync = consentSyncFor(scope, FRIENDSHIP)!;
    bus.publish({ v: 1, eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA", type: "consent.updated", state: state(true, true) } as never);
    await tick();
    expect(sync.getSnapshot().checking).toBe(false);
  });

  it("a v1 sync ignores a v2 offer event: nothing is read from it, nothing throws", () => {
    const bus = new EventBus();
    const api = { getCallConsent: jest.fn(), setCallConsent: jest.fn() } as never;
    const sync = consentSyncFor(new SessionScope({ api, bus }), FRIENDSHIP)!;
    const offer = new ReceiptServer().issue(state(true, true));
    expect(() => bus.publish({ v: 2, eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA", type: "consent.updated", offer } as never)).not.toThrow();
    expect(sync.getSnapshot()).toMatchObject({ server: null, checking: false });
  });
});
