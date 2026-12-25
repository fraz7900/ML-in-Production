/**
 * T-023 slice 2 fix pass 1: tests for the Opus review's mutation gaps that are cheap to close
 * (F-T-023-202, F-T-023-205, F-T-023-206; s2-opus-findings.json). They pass at cdf81b2 and pin behaviour the
 * suite did not check before.
 */
import { EventBus } from "../src/events/bus";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SessionScope } from "../src/sync/sessionScope";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { FRIENDSHIP, INSTALL_ID } from "../test-support/fixtures";
import { consentFake, consentState } from "../test-support/scopeHarness";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/hooks/useLoader", () => ({ useLoader: jest.fn(), messageFor: () => "failed" }));

const later = () => new Promise((resolve) => setImmediate(resolve));
const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i += 1) await later();
};
const SESSION_KEY = "yaarian.session";
const INTENT_KEY = "yaarian.cleanup";
const quietKey = (accountId: string) => `yaarian.quietWindow.${accountId}`;

describe("F-T-023-202 a session restored by load() opens its scope before it is published", () => {
  it("opened() runs once, before the signed-in state reaches subscribers", async () => {
    const order: string[] = [];
    const hooks = { opened: jest.fn(() => void order.push("opened")), ending: jest.fn(async () => undefined) };
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(sessionOf("A")) });
    const app = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({}) as never, undefined, hooks);
    app.subscribe(() => app.getView().state.kind === "signedIn" && order.push("signedIn"));
    await app.load();
    expect(order).toEqual(["opened", "signedIn"]);
    expect(hooks.opened).toHaveBeenCalledWith(sessionOf("A"));
  });
});

describe("F-T-023-205 finish and close stop the resource from taking anything new", () => {
  async function loaded() {
    const fake = consentFake();
    const scope = new SessionScope({ api: fake.api as never, bus: new EventBus() });
    const sync = consentSyncFor(scope, FRIENDSHIP)!;
    const loading = sync.load();
    fake.gets[0]!.resolve(consentState(false));
    await loading;
    return { fake, scope, sync };
  }

  it("finish() accepts no new intent: a flip during the drain is never sent", async () => {
    const { fake, sync } = await loaded();
    sync.flip(true);
    await later();
    const finishing = sync.finish();
    sync.flip(false);
    fake.puts[0]!.answer.resolve(consentState(true));
    await finishing;
    expect(fake.puts.map((put) => put.enabled)).toEqual([true]);
  });

  it("finish() takes no hints and makes no read: an event during the drain starts nothing", async () => {
    const { fake, sync } = await loaded();
    sync.flip(true);
    await later();
    const finishing = sync.finish();
    sync.onEvent(consentState(true, true));
    fake.puts[0]!.answer.resolve(consentState(true));
    await finishing;
    await settle();
    expect(fake.gets).toHaveLength(1);
  });

  it("a read reply that arrives after close is not applied", async () => {
    const { fake, scope, sync } = await loaded();
    const reading = sync.load();
    scope.close();
    fake.gets[1]!.resolve(consentState(true, true));
    await reading;
    await settle();
    expect(sync.getSnapshot().server).toEqual(consentState(false));
  });
});

describe("F-T-023-206 a cleanup that does not end the live session leaves the live session alone", () => {
  const LIVE = sessionOf("B");
  const ENDED = sessionOf("C");

  async function liveB(record?: object) {
    const storage = memoryStorage({
      [SESSION_KEY]: JSON.stringify(LIVE),
      [quietKey(LIVE.accountId)]: "{}",
      [quietKey(ENDED.accountId)]: "{}",
    });
    const store = new SessionStore(storage, () => INSTALL_ID);
    await store.load(new Date("2026-12-19"));
    if (record !== undefined) storage.data.set(INTENT_KEY, JSON.stringify(record)); // an unfinished record, left after the load
    return { storage, store };
  }

  it("a stored token that is the live one is never listed as an owner, even when an old record covers any token", async () => {
    const { storage, store } = await liveB({ sessionKey: true, quietAccountId: null }); // no owner: "whatever is stored"
    await store.clear(ENDED);
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).accountId).toBe(LIVE.accountId);
    expect(storage.data.has(quietKey(ENDED.accountId))).toBe(false);
    expect(storage.data.has(INTENT_KEY)).toBe(false);
  });

  it("the live account's quiet window is never listed, even when the ending session names the same account", async () => {
    const { storage, store } = await liveB();
    await store.clear({ ...ENDED, accountId: LIVE.accountId });
    expect(storage.data.has(quietKey(LIVE.accountId))).toBe(true);
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).accountId).toBe(LIVE.accountId);
  });
});

describe("F-T-023-401 an owner-less record is pinned to the stored token before a new session replaces it", () => {
  it("clear(null) with the stored session unreadable leaves no owner; the next save pins it, so a restart keeps the new session", async () => {
    const OLD = sessionOf("A");
    const NEW = sessionOf("C");
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(OLD) });
    const store = new SessionStore(storage, () => INSTALL_ID);
    const read = storage.getItem;
    const remove = storage.deleteItem;
    storage.getItem = (key) => (key === SESSION_KEY || key === INTENT_KEY ? Promise.reject(new Error("unreadable")) : read(key));
    storage.deleteItem = (key) => (key === INTENT_KEY || key === SESSION_KEY ? Promise.reject(new Error("transient")) : remove(key));
    await store.clear(null).catch(() => undefined); // the record is written with no owner; both deletes fail, the old session stays
    expect(JSON.parse(storage.data.get(INTENT_KEY)!).ownerTokens).toEqual([]);
    storage.getItem = read;
    storage.deleteItem = remove;
    await store.save(NEW);
    expect(JSON.parse(storage.data.get(INTENT_KEY)!).ownerTokens).toEqual([OLD.sessionToken]); // pinned to what was stored when the save came
    const restarted = await new SessionStore(memoryStorage(Object.fromEntries(storage.data)), () => INSTALL_ID).load(new Date("2026-12-19"));
    expect(restarted?.accountId).toBe(NEW.accountId);
  });
});
