import { CallControls, HEAR_AGAIN_TEXT, READY_TEXT, REFUSED_TEXT } from "../dev/HarnessCall";
import { report as appReport } from "../dev/harnessReport";

/** The whole screen, with the app's own CallLayer drawn from the element it returns. */
const open = (phone: Awaited<ReturnType<typeof world>>["a"], self: AccountId) => {
  const screen = mountShimmed(HarnessCall, { scope: phone.scope, session: { accountId: self, sessionToken: "test" }, native: {}, api: phone.api, environment: "test", wsOrigin: "ws://127.0.0.1:3000", friendship: phone.friendship } as never);
  return { screen, tree: screen.render() };
};
const partOf = (tree: unknown, type: unknown) => findAll(tree, (element) => element.type === type)[0]!;

test("the real screen closed while a Block is on its way: microphone off, both wrappers given back, a new screen works", async () => {
  const w = await world();
  const { a } = w;
  a.stop();
  const own = [a.controller.accept, a.controller.hangUp, a.controller.blockPeer];
  const finish = a.runtime.finish;
  const taps = jest.spyOn(appReport, "watch");
  const first = open(a, A);
  await connect(w);
  let answer!: () => void;
  const real = a.api.block;
  a.api.block = () => new Promise<void>((resolve) => (answer = resolve)).then(real);
  const done = a.controller.blockPeer(B);
  expect(a.mic.tracks[0]!.live).toBe(false);
  first.screen.unmount();
  expect([a.controller.accept, a.controller.hangUp, a.controller.blockPeer]).toEqual(own);
  expect(a.runtime.finish).toBe(finish);
  await wait(2);
  answer();
  expect(await done).toBe("ok");
  const second = open(a, A);
  await wait(1);
  const controls = mountShimmed(CallControls, partOf(second.tree, CallControls).props as never);
  expect(texts(controls.render())).toContain(REFUSED_TEXT);
  expect(button(controls.render(), "Call again")).toBeUndefined();
  expect(button(controls.render(), "Call")).toBeUndefined();
  second.screen.unmount();
  taps.mockRestore();
});

test("what the person sees while a Block takes long: 'Ready. Tap Call ...' and no button", async () => {
  const w = await world();
  const { a } = w;
  a.stop();
  const { screen, tree } = open(a, A);
  await connect(w);
  a.api.block = () => new Promise(() => undefined);
  void a.controller.blockPeer(B);
  a.close();
  await wait(10);
  const controls = mountShimmed(CallControls, partOf(tree, CallControls).props as never).render();
  const seen = { ready: texts(controls).includes(READY_TEXT), call: button(controls, "Call again") !== undefined };
  screen.unmount();
  expect(seen).not.toEqual({ ready: true, call: false });
});

test("the hear button: Noted, then the question from 4:00, then Noted", async () => {
  const w = await world();
  const notices = mountShimmed(CallNotices, { panel: w.a.panel, runtime: w.a.runtime, scope: w.a.scope } as never);
  await connect(w);
  const seen = () => {
    const tree = notices.render();
    const text = JSON.stringify(tree);
    return [button(tree, HEAR_LABEL) !== undefined, text.includes("Noted."), text.includes(HEAR_AGAIN_TEXT)];
  };
  const steps = [seen()];
  await wait(20);
  press(notices.render(), HEAR_LABEL);
  steps.push(seen());
  await wait(225);
  steps.push(seen());
  press(notices.render(), HEAR_LABEL);
  steps.push(seen());
  expect(steps).toEqual([[true, false, false], [false, true, false], [true, false, true], [false, true, false]]);
});
