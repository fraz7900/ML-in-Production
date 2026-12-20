/**
 * T-023 slice 2 (design consult s2-design-consult.md, sections 2 and 3): the session scope owns the synced objects,
 * the sign-out drain and the 401 path. The A5d / A6a-d acceptance cases are in clientSync.acceptance.test.ts.
 */
import { EventBus } from "../src/events/bus";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SessionScope, SIGN_OUT_DRAIN_MS, type ScopeOwned } from "../src/sync/sessionScope";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { FRIENDSHIP, INSTALL_ID } from "../test-support/fixtures";
import { REGISTER_FORM, consentFake, consentState, manualSchedule, rootOf, routedClient, signedInApp } from "../test-support/scopeHarness";
import { receiptApi, state as offerState } from "../test-support/receiptHarness";
import { memoryStorage, sessionOf, type MemoryStorage } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/hooks/useLoader", () => ({ useLoader: jest.fn(), messageFor: () => "failed" }));

const SESSION_KEY = "yaarian.session";
const later = () => new Promise((resolve) => setImmediate(resolve));
const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i += 1) await later();
};
const owned = (): ScopeOwned & { closed: number } => {
  const item = { closed: 0, finish: async () => undefined, close: () => void (item.closed += 1) };
  return item;
};
const consentEvent = (mine: boolean, mutual = false) => ({ type: "consent.updated", state: consentState(mine, mutual) }) as never;

/** Loaded consent resource owned by the scope, as a screen gets it. */
async function ownedConsent(scope: SessionScope, fake: ReturnType<typeof consentFake>, initial = consentState(false)) {
  const sync = consentSyncFor(scope, FRIENDSHIP)!;
  const loading = sync.load();
  fake.gets.at(-1)!.resolve(initial);
  await loading;
  return sync;
}

describe("scope.owned: one object per key until the scope closes (design section 1)", () => {
  it("returns the same object for a key, a new one for another key, and null once draining or closed", () => {
    const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
    const first = scope.owned("a", owned)!;
    expect(scope.owned("a", owned)).toBe(first);
    expect(scope.owned("b", owned)).not.toBe(first);
    void scope.drain();
    expect(scope.owned("a", owned)).toBeNull();
    expect(scope.owned("c", owned)).toBeNull();
    const closed = new SessionScope({ api: {} as never, bus: new EventBus() });
    closed.close();
    expect(closed.owned("a", owned)).toBeNull();
  });

  it("closing closes every owned object once; the generation grows on open, drain and close; a guard stops applying", () => {
    const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
    const item = scope.owned("a", owned)!;
    const opened = scope.generation;
    const applied: string[] = [];
    scope.guard(opened, () => applied.push("open"));
    void scope.drain();
    expect(scope.generation).toBeGreaterThan(opened);
    scope.guard(opened, () => applied.push("draining"));
    scope.close();
    scope.close();
    expect(scope.state).toBe("closed");
    expect(item.closed).toBe(1);
    scope.guard(scope.generation - 1, () => applied.push("stale"));
    expect(applied).toEqual(["open"]);
  });

  it("the drain waits for every owned object and gives up after SIGN_OUT_DRAIN_MS, clearing its timer when it settles", async () => {
    const timers = manualSchedule();
    const hung = { finish: () => new Promise<void>(() => undefined), close: jest.fn() };
    const scope = new SessionScope({ api: {} as never, bus: new EventBus(), schedule: timers.schedule });
    scope.owned("hung", () => hung);
    const draining = scope.drain();
    expect(timers.live(SIGN_OUT_DRAIN_MS)).toBe(1);
    timers.fire(SIGN_OUT_DRAIN_MS);
    await draining;
    expect(scope.state).toBe("closed");
    expect(hung.close).toHaveBeenCalledTimes(1);

    const quick = new SessionScope({ api: {} as never, bus: new EventBus(), schedule: timers.schedule });
    quick.owned("quick", owned);
    await quick.drain();
    expect(timers.live(SIGN_OUT_DRAIN_MS)).toBe(0);
    expect(quick.state).toBe("closed");
  });
});

describe("the owned ConsentSync subscribes to the scope's bus itself (design consult 2c)", () => {
  it("8 an owned consent resource with a write in flight and no view still holds a consent.updated offer as a refresh obligation (D-111)", async () => {
    const fake = receiptApi();
    const bus = new EventBus();
    const scope = new SessionScope({ api: fake.offerApi as never, bus, consentProtocol: 2 });
    const sync = consentSyncFor(scope, FRIENDSHIP)!;
    const loading = sync.load();
    fake.gets.at(-1)!.answer.resolve(offerState(false));
    await loading;
    sync.flip(true);
    await later();
    sync.dispose(); // no view
    const offer = fake.server.issue(offerState(true, true));
    bus.publish({ v: 2, eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA", type: "consent.updated", offer });
    fake.puts[0]!.answer.resolve(offerState(true)); // the pending PUT's X is confirmed even with no view
    await settle();
    expect(fake.gets).toHaveLength(1); // an idle detached resource sends no request (D-053)...
    expect(fake.posts.map((post) => post.receipt)).not.toContain(offer.receipt); // ...and no POST for the detached event
    sync.attach();
    await settle();
    expect(fake.gets).toHaveLength(2); // ...but the offer was kept as an obligation, so one read follows once a view is back
    expect(sync.getSnapshot()).toMatchObject({ checking: true, server: offerState(true) });
    fake.gets[1]!.answer.resolve(offerState(true, true)); // the fresh read, confirmed
    await settle();
    expect(sync.getSnapshot()).toMatchObject({ checking: false, server: offerState(true, true) });
  });

  it("closing the scope unsubscribes it: a later event changes nothing", async () => {
    const fake = consentFake();
    const bus = new EventBus();
    const scope = new SessionScope({ api: fake.api as never, bus });
    const sync = await ownedConsent(scope, fake);
    scope.close();
    bus.publish(consentEvent(true, true));
    await settle();
    expect(sync.getSnapshot().checking).toBe(false);
    expect(fake.gets).toHaveLength(1);
  });
});

describe("F-T-023-154 one resource per friendship: an old screen can never send its queued intent after a newer one", () => {
  it("9 R2-5: unmount with ON queued, remount, user disables: the orphan's older ON never lands last", async () => {
    const fake = consentFake();
    const scope = new SessionScope({ api: fake.api as never, bus: new EventBus() });
    const first = await ownedConsent(scope, fake, consentState(true));
    first.flip(false); // PUT OFF hangs
    first.flip(true); // ON queued
    first.dispose(); // navigate away
    const second = consentSyncFor(scope, FRIENDSHIP)!; // remount: the same object, not a second one
    expect(second).toBe(first);
    second.attach();
    void second.load();
    second.flip(false); // the user's newest intent
    for (let round = 0; round < 8; round += 1) {
      await later();
      for (const put of fake.puts) put.answer.resolve(consentState(put.enabled));
      for (const get of fake.gets) get.resolve(consentState(false));
    }
    expect(fake.puts.map((put) => put.enabled)).not.toContain(true);
    expect(second.getSnapshot().view.checked).toBe(false);
  });
});

describe("5 and 6: the sign-out drain and a 401, a failed cleanup and its retry (design consult section 3)", () => {
  it("5 a 401 reply to the enable during the drain closes the scope first: the pending disable is never sent", async () => {
    const wire = routedClient();
    const t = await signedInApp(wire.client);
    const sync = consentSyncFor(t.scope(), FRIENDSHIP)!;
    const loading = sync.load();
    wire.reply(wire.gets()[0]!, consentState(false));
    await loading;
    sync.flip(true);
    await later();
    sync.flip(false);
    const signingOut = t.app.signOut();
    await t.app.settled();
    expect(t.app.getView().state.kind).toBe("signingOut"); // the drain still waits for the enable
    wire.unauthorized(wire.puts()[0]!);
    await signingOut;
    await settle();
    expect(wire.puts()).toHaveLength(1);
    expect(t.app.getView().state.kind).toBe("signedOut"); // registration is shown once cleanup settled
    expect(t.storage.data.has(SESSION_KEY)).toBe(false);
  });

  it("6 retrySignOut after a failed clear re-runs only the clear: no second drain, no new PUT", async () => {
    const fake = consentFake();
    const t = await signedInApp(rootOf(fake.api));
    const ending = jest.spyOn(t.owner, "ending");
    const sync = await ownedConsent(t.scope(), fake);
    sync.flip(true);
    await later();
    sync.flip(false);
    const real = t.storage.deleteItem;
    let failed = false;
    t.storage.deleteItem = async (key) => {
      if (key === SESSION_KEY && !failed) {
        failed = true;
        throw new Error("transient");
      }
      return real(key);
    };
    const signingOut = t.app.signOut();
    await later();
    fake.puts[0]!.answer.resolve(consentState(true));
    await settle();
    fake.puts[1]!.answer.resolve(consentState(false));
    await signingOut;
    expect(t.app.getView().state).toEqual({ kind: "signingOut", failed: true });
    await t.app.retrySignOut();
    expect(t.app.getView().state.kind).toBe("signedOut");
    expect(ending).toHaveBeenCalledTimes(1);
    expect(fake.puts.map((put) => put.enabled)).toEqual([true, false]);
  });

  it("an ending that rejects counts as settled: sign-out still reaches signed out", async () => {
    const storage: MemoryStorage = memoryStorage({ "yaarian.installId": INSTALL_ID });
    const hooks = { opened: jest.fn(), ending: jest.fn(async () => Promise.reject(new Error("drain failed"))) };
    const app = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...sessionOf("A"), ageAssurance: "declared" }) as never, undefined, hooks);
    await app.load();
    await app.register(REGISTER_FORM);
    await app.signOut();
    expect(app.getView().state.kind).toBe("signedOut");
  });

  it("opened() runs before the signed-in state is published, and a rejection closes the scope synchronously", async () => {
    const order: string[] = [];
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
    const hooks = {
      opened: jest.fn(() => order.push("opened")),
      ending: jest.fn((_session: unknown, reason: string) => (order.push(`ending ${reason}`), Promise.resolve())),
    };
    const app = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...sessionOf("A"), ageAssurance: "declared" }) as never, undefined, hooks);
    app.subscribe(() => app.getView().state.kind === "signedIn" && order.push("signedIn"));
    await app.load();
    await app.register(REGISTER_FORM);
    expect(order.indexOf("opened")).toBeLessThan(order.indexOf("signedIn"));
    const rejecting = app.sessionRejected(sessionOf("A").sessionToken);
    expect(order.at(-1)).toBe("ending rejected"); // before the first await of sessionRejected
    await rejecting;
  });
});
