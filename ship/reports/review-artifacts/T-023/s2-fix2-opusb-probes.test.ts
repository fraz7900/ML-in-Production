/**
 * T-023 slice 2 fix pass 2: fresh Opus check (opusb) probes of F-T-023-401 edge cases. Copy into apps/mobile/__tests__.
 * Every probe is expected to PASS at bbcf357; P1, P2, P3, P5 and P6 fail at 5579246 (the 401 defect); P4 passes there.
 */
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({ useLoader: jest.fn(), messageFor: () => "failed" }));

const A = sessionOf("A");
const C = sessionOf("C");
const D = sessionOf("D");
const SESSION_KEY = "yaarian.session";
const RECORD_KEY = "yaarian.cleanup";
const now = () => new Date("2026-12-19");
const broken = async (): Promise<never> => {
  throw new Error("storage unavailable");
};
type Storage = ReturnType<typeof memoryStorage>;
const registerAs = (letter: string) => ({ ...EMPTY_REGISTER_FORM, handle: sessionOf(letter).handle, declaredAdult: true, acceptedTerms: true });
function controllerOn(storage: Storage, accounts: ReturnType<typeof sessionOf>[] = [C]) {
  const queue = [...accounts];
  return new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...queue.shift()!, ageAssurance: "declared" }) as never, now);
}
const restartOn = async (storage: Storage) => {
  const app = controllerOn(memoryStorage(Object.fromEntries(storage.data)));
  await app.load();
  return app.getView().state;
};
/** Record read fails (both attempts), session read fails, all deletes fail: the worst case leaves an owner-less record and A on disk. */
function breakAll(storage: Storage, opts: { sessionRead: boolean; sessionDelete: boolean }) {
  const get = storage.getItem;
  const del = storage.deleteItem;
  storage.getItem = (key) => (key === RECORD_KEY || (opts.sessionRead && key === SESSION_KEY) ? broken() : get(key));
  storage.deleteItem = (key) => (key === RECORD_KEY || (opts.sessionDelete && key === SESSION_KEY) ? broken() : del(key));
  return () => {
    storage.getItem = get;
    storage.deleteItem = del;
  };
}
const ownersOn = (storage: Storage) => JSON.parse(storage.data.get(RECORD_KEY)!).ownerTokens as string[];

describe("opusb F-T-023-401 edge cases", () => {
  it("P1 rejection with the record AND the session value unreadable and both deletes failing: C registers, a restart keeps C", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });
    const app = controllerOn(storage);
    await app.load();
    const heal = breakAll(storage, { sessionRead: true, sessionDelete: true });
    await app.sessionRejected(A.sessionToken);
    heal();
    expect(ownersOn(storage)).toEqual([]); // the owner-less record
    expect(storage.data.has(SESSION_KEY)).toBe(true); // A still on disk
    await app.register(registerAs("C"));
    await app.settled();
    expect(app.getView().saveStatus).toBe("saved");
    expect(ownersOn(storage)).toEqual([A.sessionToken]); // pinned before C was written
    expect(await restartOn(storage)).toMatchObject({ kind: "signedIn", session: { accountId: C.accountId } });
  });

  it("P2 the save fails AFTER the pin: the user is told, no C token is on disk, the record still names only A", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });
    const app = controllerOn(storage);
    await app.load();
    const heal = breakAll(storage, { sessionRead: true, sessionDelete: true });
    await app.sessionRejected(A.sessionToken);
    heal();
    const set = storage.setItem;
    storage.setItem = (key, value) => (key === SESSION_KEY ? broken() : set(key, value));
    await app.register(registerAs("C"));
    await app.settled();
    storage.setItem = set;
    expect(app.getView().saveStatus).toBe("failed");
    expect(app.getView().notice).not.toBeNull();
    expect(app.getView().state.kind).toBe("signedIn"); // signed in for this run, not stuck
    expect(ownersOn(storage)).toEqual([A.sessionToken]);
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).accountId).toBe(A.accountId);
    expect(await restartOn(storage)).toMatchObject({ kind: "signedOut" }); // the ended A is erased at restart
  });

  it("P3 restart between the cleanup and the save: load cannot read the record, the user registers C, a restart keeps C", async () => {
    const first = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });
    const app = controllerOn(first);
    await app.load();
    const heal = breakAll(first, { sessionRead: true, sessionDelete: true });
    await app.sessionRejected(A.sessionToken);
    heal();
    // Process restart: the owner-less record and A are on disk; the first record read at start fails.
    const storage = memoryStorage(Object.fromEntries(first.data));
    const get = storage.getItem;
    let failures = 1;
    storage.getItem = (key) => (key === RECORD_KEY && failures-- > 0 ? broken() : get(key));
    const second = controllerOn(storage);
    await second.load();
    expect(second.getView().state.kind).toBe("storageError");
    await second.register(registerAs("C"));
    await second.settled();
    expect(second.getView().saveStatus).toBe("saved");
    expect(await restartOn(storage)).toMatchObject({ kind: "signedIn", session: { accountId: C.accountId } });
  });

  it("P4 two quick sign-ups: C is rejected before its save runs, D registers; a restart keeps D", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });
    const app = controllerOn(storage, [C, D]);
    await app.load();
    const heal = breakAll(storage, { sessionRead: true, sessionDelete: true });
    await app.sessionRejected(A.sessionToken);
    heal();
    await app.register(registerAs("C"));
    await app.sessionRejected(C.sessionToken);
    await app.register(registerAs("D"));
    await app.settled();
    expect(app.getView().saveStatus).toBe("saved");
    expect(await restartOn(storage)).toMatchObject({ kind: "signedIn", session: { accountId: D.accountId } });
  });

  it("P5 the record is still unreadable when C saves: the save fails and the user is told; the next start does not restore a stale session", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });
    const app = controllerOn(storage);
    await app.load();
    const heal = breakAll(storage, { sessionRead: true, sessionDelete: true });
    await app.sessionRejected(A.sessionToken);
    const get = storage.getItem;
    storage.getItem = (key) => (key === RECORD_KEY ? broken() : get(key)); // record unreadable through the save
    await app.register(registerAs("C"));
    await app.settled();
    heal();
    expect(app.getView().saveStatus).toBe("failed");
    expect(app.getView().notice).not.toBeNull();
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).accountId).toBe(A.accountId); // C was never written without a pinned record
    expect(await restartOn(storage)).toMatchObject({ kind: "signedOut" });
  });

  it("P6 owner-less record, session delete succeeded (nothing stored): the pin turns the session erase off, C survives a restart", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });
    const app = controllerOn(storage);
    await app.load();
    const heal = breakAll(storage, { sessionRead: true, sessionDelete: false });
    await app.sessionRejected(A.sessionToken);
    heal();
    expect(storage.data.has(SESSION_KEY)).toBe(false);
    await app.register(registerAs("C"));
    await app.settled();
    expect(JSON.parse(storage.data.get(RECORD_KEY)!).sessionKey).toBe(false);
    expect(await restartOn(storage)).toMatchObject({ kind: "signedIn", session: { accountId: C.accountId } });
  });
});
