/**
 * T-023 slice 2 round-2 (Opus delta review) reproductions. Copy into apps/mobile/__tests__ and run with Jest.
 * F-T-023-401: fails at 5579246 (fix pass 1), passes at cdf81b2.
 * F-T-023-205 (residual): passes at 5579246; fails under the finish-takes-hints mutant that s2Fix1Guards 205 lets survive.
 */
import { EventBus } from "../src/events/bus";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SessionScope } from "../src/sync/sessionScope";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { FRIENDSHIP, INSTALL_ID } from "../test-support/fixtures";
import { consentFake, consentState } from "../test-support/scopeHarness";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({ useLoader: jest.fn(), messageFor: () => "failed" }));

const A = sessionOf("A");
const C = sessionOf("C");
const SESSION_KEY = "yaarian.session";
const RECORD_KEY = "yaarian.cleanup";
const now = () => new Date("2026-12-19");
const broken = async (): Promise<never> => {
  throw new Error("storage unavailable");
};
const later = () => new Promise((resolve) => setImmediate(resolve));
const controllerOn = (storage: ReturnType<typeof memoryStorage>) =>
  new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...C, ageAssurance: "declared" }) as never, now);

describe("F-T-023-401 an unreadable record on the rejection path must not erase a LATER account's saved session", () => {
  it("A is rejected while the cleanup record cannot be read and its delete fails; C registers and saves; a restart restores C", async () => {
    // Arrange: A restored from disk.
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });
    const app = controllerOn(storage);
    await app.load();
    expect(app.getView().state.kind).toBe("signedIn");
    // The record read fails twice (the UNREADABLE branch) and the record delete fails, so the record stays on disk.
    const get = storage.getItem;
    const del = storage.deleteItem;
    storage.getItem = (key) => (key === RECORD_KEY ? broken() : get(key));
    storage.deleteItem = (key) => (key === RECORD_KEY ? broken() : del(key));

    // Act 1: the server rejects A. The controller signs out at once and does NOT gate registration on the erase.
    await app.sessionRejected(A.sessionToken);
    storage.getItem = get;
    storage.deleteItem = del;
    expect(app.getView().state.kind).toBe("signedOut");
    expect(storage.data.has(RECORD_KEY)).toBe(true);
    expect(storage.data.has(SESSION_KEY)).toBe(false); // A itself is gone

    // Act 2: the user registers a NEW account C; its save succeeds.
    await app.register({ ...EMPTY_REGISTER_FORM, handle: C.handle, declaredAdult: true, acceptedTerms: true });
    await app.settled();
    expect(app.getView().saveStatus).toBe("saved");
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).accountId).toBe(C.accountId);

    // Assert: a restart must restore C (the record only ever concerned A). At 5579246 the record lists no owner
    // ("erase whatever is stored"), so the replay deletes C's token: the account C is lost.
    const restart = controllerOn(memoryStorage(Object.fromEntries(storage.data)));
    await restart.load();
    expect(restart.getView().state.kind).toBe("signedIn");
  });
});

describe("F-T-023-205 (residual) finish() takes no hints (a hint during the drain must not keep a satisfied entry alive)", () => {
  it("a queued OFF already satisfied by the in-flight reply is retired, not sent, even if an event arrives during the drain", async () => {
    const fake = consentFake();
    const scope = new SessionScope({ api: fake.api as never, bus: new EventBus() });
    const sync = consentSyncFor(scope, FRIENDSHIP)!;
    const loading = sync.load();
    fake.gets[0]!.resolve(consentState(false));
    await loading;
    sync.flip(true); // PUT true in flight
    await later();
    sync.flip(false); // OFF queued behind it
    const finishing = sync.finish();
    sync.onEvent(consentState(true, true)); // a live event during the drain: must be ignored
    fake.puts[0]!.answer.resolve(consentState(false)); // the server holds OFF: the queued OFF is satisfied
    await finishing;
    for (let i = 0; i < 5; i += 1) await later();
    expect(fake.puts.map((put) => put.enabled)).toEqual([true]);
    expect(fake.gets).toHaveLength(1);
  });
});
