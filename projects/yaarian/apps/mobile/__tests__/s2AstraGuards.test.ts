// Run in apps/mobile/__tests__. Strengthen the committed tests against the survival probes.
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { SIGN_OUT_DRAIN_MS, ScopeOwner } from "../src/sync/sessionScope";
import { SessionStore } from "../src/session/sessionStore";
import { AuthController } from "../src/session/authController";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";
import { FRIENDSHIP, INSTALL_ID } from "../test-support/fixtures";
import { consentState, routedClient, signedInApp, REGISTER_FORM } from "../test-support/scopeHarness";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({ messageFor: () => "failed" }));
const later = () => new Promise(resolve => setImmediate(resolve));
it("307 401 during drain drops a pending OFF even when a held hint prevents retireSatisfied", async () => {
  const wire = routedClient();
  const t = await signedInApp(wire.client);
  const sync = consentSyncFor(t.scope(), FRIENDSHIP)!;
  const first = sync.load();
  wire.reply(wire.gets()[0]!,consentState(false));
  await first;
  sync.flip(true);
  sync.flip(false);
  sync.onEvent(consentState(true));
  expect(sync.getSnapshot().checking).toBe(true);
  const ended = t.app.signOut();
  await t.app.settled();
  wire.unauthorized(wire.puts()[0]!);
  await later();
  expect(wire.puts()).toHaveLength(1);
  expect(t.scope().state).toBe("closed");
  await ended;
});
it("308 drain deadline is five seconds", () => expect(SIGN_OUT_DRAIN_MS).toBe(5000));
it("308 closing releases the consent listener", async () => {
  const t = await signedInApp(routedClient().client);
  const unsubscribe = jest.fn();
  jest.spyOn(t.scope().bus,"subscribe").mockReturnValue(unsubscribe);
  consentSyncFor(t.scope(),FRIENDSHIP);
  t.scope().close();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});
it("308 first signed-in publication already has a scope", async () => {
  const owner = new ScopeOwner(routedClient().client, jest.fn());
  const app = new AuthController(new SessionStore(memoryStorage(),()=>INSTALL_ID), async()=>({...sessionOf("A"),ageAssurance:"declared"}) as never,undefined,owner);
  const states: unknown[] = [];
  app.subscribe(()=>{if(app.getView().state.kind==="signedIn") states.push(owner.current()?.state);});
  await app.load();
  await app.register(REGISTER_FORM);
  expect(states[0]).toBe("open");
});
it("309 owner releases its closed scope after sign-out", async () => {
  const t = await signedInApp(routedClient().client);
  const old = t.scope();
  await t.app.signOut();
  expect(old.state).toBe("closed");
  expect(t.owner.current() === null).toBe(true);
});
