// Copy to apps/mobile/__tests__ and run Jest in band. All disk snapshots are synthetic.
import { AuthController, STORAGE_SAVE_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID } from "../test-support/fixtures";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({ messageFor: () => "failed" }));

const first = sessionOf("A"), next = sessionOf("B");
const session = "yaarian.session", cleanup = "yaarian.cleanup";
const quiet = "yaarian.quietWindow." + first.accountId;
const clock = () => new Date("2026-12-19");
const unavailable = async (): Promise<never> => { throw Error("storage unavailable"); };
const controller = (disk: ReturnType<typeof memoryStorage>) =>
  new AuthController(new SessionStore(disk, () => INSTALL_ID), async () => ({ ...next, ageAssurance: "declared" }) as never, clock);
async function start() {
  const disk = memoryStorage({ [session]: JSON.stringify(first), [quiet]: "{}", "yaarian.installId": INSTALL_ID });
  const app = controller(disk);
  await app.load();
  expect(app.token()).toBe(first.sessionToken);
  return { disk, app, read: disk.getItem, erase: disk.deleteItem, write: disk.setItem };
}

it("601 a failed replacement save and sign-out cannot uncover an already rejected session", async () => {
  const { disk, app, read, write } = await start();
  disk.getItem = k => k === session || k === cleanup ? unavailable() : read(k);
  disk.deleteItem = unavailable;
  await app.sessionRejected(first.sessionToken);
  expect(JSON.parse(disk.data.get(cleanup)!).sessionKey).toBe(true);
  const before = controller(memoryStorage(Object.fromEntries(disk.data)));
  await before.load();
  expect(before.getView().state.kind).toBe("signedOut");

  // The record is readable again, but the session key remains inaccessible.
  disk.getItem = k => k === session ? unavailable() : read(k);
  disk.setItem = (k, v) => k === session ? unavailable() : write(k, v);
  await app.register(REGISTER_FORM);
  await app.settled();
  expect(app.token()).toBe(next.sessionToken);
  expect(app.getView()).toMatchObject({saveStatus: "failed", notice: STORAGE_SAVE_TEXT});
  await app.signOut();
  expect(app.getView().state).toEqual({kind: "signingOut", failed: true});
  expect(JSON.parse(disk.data.get(cleanup)!).quietAccountId).toBe(next.accountId);
  const after = controller(memoryStorage(Object.fromEntries(disk.data)));
  await after.load();
  expect(after.getView().state.kind).toBe("signedOut");
});

it("303 two transient cleanup read failures must not orphan an earlier quiet window", async () => {
  const { disk, app, read, erase } = await start();
  disk.deleteItem = unavailable;
  await app.sessionRejected(first.sessionToken);
  disk.deleteItem = erase;
  await app.register(REGISTER_FORM);
  await app.settled();
  expect(app.getView().saveStatus).toBe("saved");
  let left = 2;
  disk.getItem = k => k === cleanup && left-- > 0 ? unavailable() : read(k);
  await app.signOut();
  if (app.getView().state.kind === "signingOut") await app.retrySignOut();
  const copy = memoryStorage(Object.fromEntries(disk.data));
  const restart = controller(copy);
  await restart.load();
  expect(restart.getView().state.kind).toBe("signedOut");
  expect(copy.data.has(cleanup)).toBe(false);
  expect(copy.data.has(quiet)).toBe(false);
});

it("an unreadable cleanup at save fails visibly without writing the replacement session", async () => {
  const { disk, app, read } = await start();
  disk.deleteItem = unavailable;
  await app.sessionRejected(first.sessionToken);
  disk.getItem = k => k === cleanup ? unavailable() : read(k);
  await app.register(REGISTER_FORM);
  await app.settled();
  expect(app.getView()).toMatchObject({state:{kind:"signedIn"}, saveStatus:"failed", notice:STORAGE_SAVE_TEXT});
  expect(disk.log).not.toContain("set " + session);
});
