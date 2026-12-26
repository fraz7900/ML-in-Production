// Review only, A7b2: every guard, by finger and by a screen reader, on the real app with React Native's own Pressable.
import { app, fakes, unfake, press, turn, pass, reach, DEL, no, type App, type Screen } from "./app";

let roots: Screen[] = [];
let ms = 0;
beforeEach(() => { fakes(); roots = []; ms = performance.now(); });
afterEach(() => { roots.forEach((s) => s.render(null)); unfake(); });

const event = () => ({ persist() {}, currentTarget: { measure() {} }, nativeEvent: { pageX: 40, pageY: 50 } });
const down = (s: Screen, label: string) => { const p = s.button(label)!.props; const e = event(); expect(p.onStartShouldSetResponder()).toBe(true); p.onResponderGrant(e); return { up: async () => { p.onResponderRelease(e); await turn(); await turn(); }, away: async () => { p.onResponderTerminate(e); await pass(170); await turn(); } }; }; // React Native tells a press-out up to 130 ms late
/** From here the elapsed clock is ours; the wall clock too. */
const clocks = () => { let wall = Date.now(); jest.spyOn(performance, "now").mockImplementation(() => ms); jest.spyOn(Date, "now").mockImplementation(() => wall); return { wall: (by: number) => void (wall += by) }; };

type Place = { name: string; label: string; done: (a: App) => boolean; open: (a: App, s: Screen) => Promise<void>; barred?: boolean };
const places: Place[] = [
  { name: "delete", label: "Delete for good", done: (a) => a.count(DEL) > 0, open: async (_, s) => { await press(s, "Settings"); await press(s, "Delete my account"); } },
  { name: "suspended", label: "Yes, sign out", barred: true, done: (a) => a.auth.getView().state.kind !== "signedIn", open: async (_, s) => { await press(s, "Sign out"); } },
  { name: "suspended delete", label: "Delete for good", barred: true, done: (a) => a.count(DEL) > 0, open: async (_, s) => { await press(s, "Delete my account"); } },
  { name: "call", label: "Decline", done: (a) => a.calls().controller.snapshot().phase !== "incomingRinging", open: async (a) => { await a.ring(); } },
];
async function at(place: Place) {
  const a = await app();
  if (place.barred) a.server.barred = { status: "suspended", reason: "spam", until: null };
  const s = await a.start(); roots.push(s);
  if (place.barred) { await a.auth.checkAccount(); await turn(); }
  const clock = clocks();
  await place.open(a, s);
  expect(s.button(place.label)).toBeDefined();
  return { a, s, clock, done: () => place.done(a) };
}

describe.each(places)("$name", (place) => {
  it.each([-86_400_000, -3_000, 0, 3_000, 86_400_000])("wall clock %i: dead for 499 ms, alive at 500", async (by) => {
    const { s, clock, done } = await at(place);
    clock.wall(by);
    ms += 499; await press(s, place.label);
    expect(done()).toBe(false);
    ms += 1; await press(s, place.label);
    expect(done()).toBe(true);
  });
  it("a touch: begun inside and lifted after does nothing, the next one counts", async () => {
    const { s, done } = await at(place);
    ms += 499; const finger = down(s, place.label);
    ms += 700; await finger.up();
    expect(done()).toBe(false);
    const next = down(s, place.label); await next.up();
    expect(done()).toBe(true);
  });
  it("dragged away inside, then a new touch counts", async () => {
    const { s, done } = await at(place);
    ms += 100; await down(s, place.label).away();
    ms += 700; await down(s, place.label).up();
    expect(done()).toBe(true);
  });
  it("dragged away inside, then a screen reader's activation counts", async () => {
    const { s, done } = await at(place);
    ms += 100; await down(s, place.label).away();
    ms += 60_000; await press(s, place.label);
    expect(done()).toBe(true);
  });
  it("the app asleep inside the half second, the elapsed clock standing still: dead for no longer than the rest", async () => {
    const { s, clock, done } = await at(place);
    ms += 200; clock.wall(3_600_000);
    ms += 300; await press(s, place.label);
    expect(done()).toBe(true);
  });
});

it("the sign-out question: the same", async () => {
  const a = await app(); const s = await a.start(); roots.push(s);
  await press(s, "Settings"); const clock = clocks();
  await press(s, "Sign out on this phone");
  console.log(reach(s).buttons);
  const yes = reach(s).buttons.find((label) => /sign out/i.test(label) && !/stay|settings/i.test(label))!;
  clock.wall(-9_000); ms += 499; await press(s, yes);
  expect(a.auth.getView().state.kind).toBe("signedIn");
  const finger = down(s, yes); ms += 900; await finger.up();
  expect(a.auth.getView().state.kind).toBe("signedIn");
  await press(s, yes);
  expect(a.auth.getView().state.kind).not.toBe("signedIn");
});

it("a touch that was dragged off one call's button, long before, and a screen reader on the next call", async () => {
  const a = await app(); const s = await a.start(); roots.push(s);
  jest.spyOn(performance, "now").mockImplementation(() => ms);
  const first = await a.ring();
  ms += 5_000; await down(s, "Decline").away();
  await a.giveUp(first); await turn();
  console.log(a.calls().controller.snapshot().phase, reach(s).buttons);
  ms += 600; await press(s, "Close");
  const deadOnce = s.button("Close") !== undefined; // the stale touch is used up by this one
  if (deadOnce) await press(s, "Close");
  expect(s.button("Close")).toBeUndefined();
  expect(deadOnce).toBe(false);
  await a.ring();
  ms += 60_000; await press(s, "Decline");
  expect(a.calls().controller.snapshot().phase).not.toBe("incomingRinging");
});

it("revealed by a failure: half a second from then, whatever was before, and never longer", async () => {
  const a = await app(); const s = await a.start(); roots.push(s);
  await press(s, "Settings"); await press(s, "Delete my account");
  jest.spyOn(performance, "now").mockImplementation(() => ms);
  ms += 1_000;
  let fail!: () => void;
  a.answers.set(DEL, () => new Promise((done) => { fail = () => done(no(503, "unavailable")); }));
  await press(s, "Delete for good");
  await a.ring(); ms += 9_000;
  fail(); await turn(); await turn();
  ms += 499; await press(s, "Decline");
  expect(a.calls().controller.snapshot().phase).toBe("incomingRinging");
  ms += 1; await press(s, "Decline");
  expect(a.calls().controller.snapshot().phase).not.toBe("incomingRinging");
  await pass(1);
});
