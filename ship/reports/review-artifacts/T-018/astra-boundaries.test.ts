// Copy into an archived apps/mobile/__tests__ at 3e5d4bf or 1dc3f57. Run jest --runInBand astra-boundaries
import type { CallConsentState } from "@yaarian/shared";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { ConsentSync } from "../src/viewmodel/consentSync";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID, FRIENDSHIP } from "../test-support/fixtures";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const tick = () => new Promise(resolve => setImmediate(resolve));
const A = sessionOf("A");
const key = "yaarian.session";
const app = (storage: ReturnType<typeof memoryStorage>) =>
  new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({...A, ageAssurance: "declared"}) as never);
it("section 7: while save hangs signed-in requires a visible notice", async () => {
  const store = memoryStorage({"yaarian.installId":INSTALL_ID});
  const gate = deferred();
  store.gates.set("set "+key, gate.promise);
  const auth = app(store);
  await auth.register({...EMPTY_REGISTER_FORM, handle:"chai_lover", declaredAdult:true, acceptedTerms:true});
  await tick();
  const before = auth.getView();
  expect(store.log).toContain("set "+key);
  expect(store.data.has(key)).toBe(false);
  gate.resolve();
  await auth.settled();
  expect(before.state.kind !== "signedIn" || !!before.notice).toBe(true);
});
it("section 7 'at any point': restart before the intent becomes durable", async () => {
  const store = memoryStorage({[key]:JSON.stringify(A)});
  const auth = app(store);
  await auth.load();
  const gate = deferred();
  store.gates.set("set yaarian.cleanup",gate.promise);
  const pending = auth.signOut();
  await tick();
  expect(auth.getView().state.kind).toBe("signingOut");
  expect(store.log.at(-1)).toBe("set yaarian.cleanup");
  const restarted = app(memoryStorage(Object.fromEntries(store.data)));
  await restarted.load();
  gate.resolve();
  await pending;
  expect(restarted.getView().state.kind).toBe("signedOut");
});
it("a delayed enable event must not undo a later confirmed disable", async () => {
  const state = (mine:boolean) => ({friendshipId: FRIENDSHIP, warmedUp:true, mine, mutual:false}) as CallConsentState;
  let server = state(false);
  const sync = new ConsentSync({
    getCallConsent:async()=>server,
    setCallConsent:async({enabled})=>server=state(enabled)
  }, FRIENDSHIP);
  await sync.load();
  sync.flip(true);
  await tick();
  const delayed = server;
  expect(delayed.mine).toBe(true);
  sync.flip(false);
  await tick();
  expect(server.mine).toBe(false);
  expect(sync.getSnapshot().server?.mine).toBe(false);
  sync.onEvent(delayed); // disable event lost under M1
  await tick();
  expect(sync.getSnapshot().server?.mine).toBe(server.mine);
});
