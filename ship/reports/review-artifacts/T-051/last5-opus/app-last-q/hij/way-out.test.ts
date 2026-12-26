// Review only (476): a sign-in that is no longer erased in silence must leave a way out that also holds at the next start.
import { AuthController } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/authController";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { INSTALL_ID } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { memoryStorage, sessionOf, tokenFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const KEY = "yaarian.session";
const MARK = "yaarian.cleanup";
const quiet = () => new Promise<never>(() => undefined);
const start = (storage: ReturnType<typeof memoryStorage>) =>
  new AuthController(new SessionStore(storage, () => INSTALL_ID), quiet as never, undefined, undefined, {
    api: { renewSession: quiet, accountStatus: quiet, deleteSession: async () => undefined } as never,
    schedule: () => () => undefined,
  });

const good = JSON.stringify(sessionOf("A"));
it.each<[string, string, object, string]>([
  ["damaged, the mark names another", "{cut", { sessionKey: true, ownerTokens: [tokenFor("B")], quietAccountId: null }, "storageError"],
  ["good, a later build's mark", good, { sessionKey: true, owners2: [tokenFor("B")], quietAccountId: null }, "storageError"],
  ["good, the mark names it", good, { sessionKey: true, ownerTokens: [tokenFor("A")], quietAccountId: null }, "signedOut"],
  ["good, the mark names another", good, { sessionKey: true, ownerTokens: [tokenFor("B")], quietAccountId: null }, "signedIn"],
  ["good, this build's mark without a name", good, { sessionKey: true, ownerTokens: [], quietAccountId: null }, "signedOut"],
  ["good, a later build's mark that leaves the sign-in alone", good, { sessionKey: false, owners2: [], quietAccountId: null }, "signedIn"],
])("%s", async (_name, stored, mark, expected) => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: stored, [MARK]: JSON.stringify(mark) });
  const auth = start(storage);
  await auth.load().catch(() => undefined);
  expect(auth.getView().state.kind).toBe(expected);
  if (expected !== "storageError") return;
  await auth.retryLoad().catch(() => undefined);
  expect([auth.getView().state.kind, storage.data.get(KEY)]).toEqual(["storageError", stored]);
  await auth.startOver();
  expect([auth.getView().state.kind, storage.data.has(KEY), storage.data.has(MARK)]).toEqual(["signedOut", false, false]);
  const next = start(storage);
  await next.load();
  expect(next.getView().state.kind).toBe("signedOut");
});
