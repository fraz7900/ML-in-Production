// Copy into apps/mobile/__tests__ and run Jest in band.
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { ConsentToggle } from "../src/screens/ConsentToggle";
import { FRIENDSHIP } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { consentFake, consentState, rootOf, signedInApp } from "../test-support/scopeHarness";
jest.mock("react", () => jest.requireActual("../test-support/reactShim").shimmedReact(jest.requireActual("react")));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({ messageFor: () => "failed" }));
const later = () => new Promise(resolve => setImmediate(resolve));
async function setup(on: boolean) {
  const fake = consentFake();
  const t = await signedInApp(rootOf(fake.api));
  const scope = t.scope();
  const sync = consentSyncFor(scope, FRIENDSHIP)!;
  sync.attach();
  const first = sync.load();
  fake.gets[0]!.resolve(consentState(on,on));
  await first;
  return {fake, scope, sync, app:t.app};
}
it("304 a drain must send OFF without publishing either PUT result to a subscribed view", async () => {
  const {app, scope, sync, fake} = await setup(false);
  sync.flip(true);
  sync.flip(false);
  const listener = jest.fn();
  sync.subscribe(listener);
  const ending = app.signOut();
  expect(scope.state).toBe("draining");
  fake.puts[0]!.answer.resolve(consentState(true,true));
  await later();
  expect(fake.puts.map(p=>p.enabled)).toEqual([true,false]);
  fake.puts[1]!.answer.resolve(consentState(false));
  await ending;
  expect(listener).toHaveBeenCalledTimes(0);
});
it("305 first remount render must not claim mutual ON after an accepted detached OFF read", async () => {
  const {scope,sync,fake} = await setup(true);
  const read = sync.load();
  sync.dispose();
  fake.gets[1]!.resolve(consentState(false));
  await read;
  const screen = mountShimmed(ConsentToggle, {scope,friendship:{id:FRIENDSHIP}} as never);
  const render = () => {
    const tree = screen.render()!;
    return {checked:tree.props.children[0].props.children[0].props.value, note:tree.props.children[1].props.text};
  };
  const first = render();
  expect(render()).toEqual({checked:false,note:null});
  expect(first).toEqual({checked:false,note:null});
});
it("306 detaching one of two subscribed views must not silently discard OFF from the other", async () => {
  const {scope,sync,fake} = await setup(true);
  const unsubscribe = sync.subscribe(jest.fn());
  const other = consentSyncFor(scope,FRIENDSHIP)!;
  other.subscribe(jest.fn());
  other.attach();
  unsubscribe();
  sync.dispose();
  other.flip(false);
  await later();
  expect(fake.puts.map(p=>p.enabled)).toEqual([false]);
});
