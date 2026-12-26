// Adapter supplies both prop shapes. The effect wrapper captures the actual cleanup callback on each mount.
import { ConsentToggle } from "../src/screens/ConsentToggle";
import { SessionScope } from "../src/sync/sessionScope";
import { EventBus } from "../src/events/bus";
import { FRIENDSHIP } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { consentFake, consentState } from "../test-support/scopeHarness";
const mockCleanup: (() => void)[] = [];
jest.mock("react", () => {
  const shim = jest.requireActual("../test-support/reactShim").shimmedReact(jest.requireActual("react"));
  return {...shim, useEffect:(fn:()=>()=>void)=>shim.useEffect(()=>{mockCleanup.push(fn())})};
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({ messageFor: () => "failed" }));
const later = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  const fake = consentFake();
  const bus = new EventBus();
  const scope = new SessionScope({api:fake.api as never,bus});
  const mount = () => {
    const screen = mountShimmed(ConsentToggle,{api:fake.api,scope,bus,friendship:{id:FRIENDSHIP}} as never);
    const render = () => {
      const tree = screen.render()!;
      return {toggle:tree.props.children[0].props.children[0].props,note:tree.props.children[1].props.text};
    };
    const first = render();
    const unmount = mockCleanup.pop()!;
    return {first,unmount,render};
  };
  return {mount,fake};
}
it("305 remount after a completed OFF must not show mutual ON",async()=>{
  const {mount,fake} = fixture();
  const first = mount();
  fake.gets[0]!.resolve(consentState(true,true));
  await later();
  expect(first.render().note).toBe("you can both call");
  first.unmount();
  const second = mount();
  second.unmount();
  fake.gets[1]!.resolve(consentState(false));
  await later();
  const third = mount();
  expect(third.first.note).not.toBe("you can both call");
});
it("306 unmounting a second view must not drop the first view's disable",async()=>{
  const {mount,fake} = fixture();
  const first = mount();
  const second = mount();
  for(const read of fake.gets) read.resolve(consentState(true,true));
  await later();
  second.unmount();
  const {toggle} = first.render();
  expect(toggle.value).toBe(true);
  expect(toggle.disabled).toBe(false);
  toggle.onValueChange(false);
  await later();
  expect(fake.puts.map(p=>p.enabled)).toEqual([false]);
});
