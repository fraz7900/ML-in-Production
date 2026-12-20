// Run in apps/mobile/__tests__. Strengthen the committed tests against the survival probes.
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { SIGN_OUT_DRAIN_MS, ScopeOwner } from "../src/sync/sessionScope";
import { SessionStore } from "../src/session/sessionStore";
import { AuthController } from "../src/session/authController";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";
import { FRIENDSHIP, INSTALL_ID } from "../test-support/fixtures";
import { routedClient, signedInApp, REGISTER_FORM } from "../test-support/scopeHarness";
import { ReceiptServer, state as offerState } from "../test-support/receiptHarness";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({ messageFor: () => "failed" }));
const later = () => new Promise(resolve => setImmediate(resolve));
it("307 401 during drain drops a pending OFF even when an unresolved offer keeps the resource checking (D-111)", async () => {
  const wire = routedClient();
  const t = await signedInApp(wire.client, { consentProtocol: 2 });
  const server = new ReceiptServer();
  const sync = consentSyncFor(t.scope(), FRIENDSHIP)!;
  const first = sync.load();
  wire.reply(wire.gets()[0]!,server.issue(offerState(false)));
  await later();
  wire.reply(wire.posts()[0]!,{revision:1});
  await first;
  sync.flip(true);
  sync.flip(false);
  sync.onEvent(server.issue(offerState(true)));
  expect(sync.getSnapshot().checking).toBe(true); // the offer's POST is held
  const ended = t.app.signOut();
  await t.app.settled();
  wire.unauthorized(wire.puts()[0]!);
  await later();
  expect(wire.puts()).toHaveLength(1);
  expect(t.scope().state).toBe("closed");
  wire.reply(wire.posts()[1]!,{revision:2}); // the late confirmation
  await later();
  expect(sync.getSnapshot().server).toEqual(offerState(false)); // nothing is applied
  expect(wire.posts()).toHaveLength(2); // and no further request is sent
  expect(wire.gets()).toHaveLength(1);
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
