// Copy to apps/mobile/__tests__ in a disposable Yaarian checkout of either revision.
// After the guarded npm ci and npm run build:shared, run from projects/yaarian:
// npm run test -w @yaarian/mobile -- --runInBand completion.test.ts
import { AuthController, STORAGE_CLEAR_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import { deferred, memoryStorage, sessionOf, type MemoryStorage } from "../test-support/storageFakes";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const A = sessionOf("A"), B = sessionOf("B");
const key = "yaarian.session", marker = "yaarian.cleanup", quiet = "yaarian.quietWindow." + A.accountId;
const form = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const app = (s: MemoryStorage) => new AuthController(new SessionStore(s, () => INSTALL_ID), async () => ({ ...B, ageAssurance: "declared" }) as never);
const seed = () => memoryStorage({ "yaarian.installId": INSTALL_ID, [key]: JSON.stringify(A) });
const later = () => new Promise<void>(resolve => setImmediate(resolve));
it("reaches the final cleanup deletion and retires the intent before registration", async () => {
  const s = seed(), c = app(s), gate = deferred();
  await c.load();
  s.gates.set("delete " + marker, gate.promise);
  const pending = c.signOut();
  await new Promise<void>(done=>setImmediate(done));
  const last = s.log.at(-1), state = c.getView().state.kind, marked = s.data.has(marker);
  gate.resolve();
  await pending;
  expect(last).toBe("delete " + marker);
  expect(state).toBe("signingOut");
  expect(marked).toBe(true);
  expect(s.data.has(marker)).toBe(false);
  expect(c.getView().state.kind).toBe("signedOut");
});
