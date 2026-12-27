// Review only (F5f, O): points 2 and 3. Is the thanks ever said where nobody can perceive it, or said and gone at once;
// do the line and the storage notice stay too long, or fall silent? Prints what is seen; the expectations stand in each test.
import { action, begin, CARD, deferred, end, FRIENDSHIP, jsonResponse, mount, ORIGINS, phoneApp, press, React, type Mounted } from "./saved/remount"; // first: one React for all
import { SignedInApp } from "../../projects/yaarian/apps/mobile/src/SignedInApp";
import * as kit from "../../projects/yaarian/apps/mobile/src/ui/kit";
import { bar, boxOf, broken, cover, lift, ok, openTile, PROFILE, seenNow, sendAndBack, start } from "./hand";

afterEach(() => end());
const BOTH = ["ios", "android"] as const;
const missing = () => jsonResponse({ error: "not_found" }, 404);

/** The app built anew over a profile that is held, broken or missing, with one report still out. */
async function rebuilt(os: "ios" | "android", mode: "held" | "broken" | "missing") {
  const { ears, q } = await start(os);
  const post = await sendAndBack(q, q.app);
  const good = q.answers.get(PROFILE)!;
  const held = deferred<Response>();
  q.answers.set(PROFILE, mode === "held" ? () => held.promise : mode === "broken" ? broken : missing);
  q.app.unmount();
  const app = q.rebuild();
  await app.pass();
  const loaded = async () => {
    q.answers.set(PROFILE, good);
    if (mode === "held") held.resolve(await good());
    else await press(app, "Try again");
    await app.pass();
  };
  return { ears, q, post, app, loaded };
}

for (const os of BOTH) for (const mode of ["held", "broken", "missing"] as const) {
  test(`A1 ${os} ${mode}: "Please update" over the bare screen, the answer beneath it`, async () => {
    begin(os);
    const t = await rebuilt(os, mode);
    expect(await cover(t.q, t.app)).toBe(true);
    t.post.resolve(ok());
    await t.app.pass(3000);
    const under = [t.ears.said(), t.ears.underCover(), seenNow(t.app)];
    await press(t.app, "Not now");
    const after = [t.ears.said(), seenNow(t.app)];
    if (mode !== "missing") await t.loaded();
    const then = [t.ears.said(), seenNow(t.app)];
    console.log("A1", os, mode, JSON.stringify({ under, after, then, tabs: action(t.app, "Settings") !== undefined }));
    expect([under, after, then]).toEqual([[0, 0, false], [1, true], [1, true]]);
    t.app.unmount();
  });
  test(`A2 ${os} ${mode}: the sign-out question over the bare screen, the answer beneath it, then staying`, async () => {
    begin(os);
    const t = await rebuilt(os, mode);
    await press(t.app, "Sign out on this phone");
    t.post.resolve(ok());
    await t.app.pass(3000);
    const under = [t.ears.said(), t.ears.underCover(), seenNow(t.app)];
    const stay = ["Stay signed in", "Stay", "Go back", "Back", "Not now"].find((label) => action(t.app, label) !== undefined);
    if (stay === undefined) throw new Error(t.app.text());
    await press(t.app, stay);
    const after = [t.ears.said(), seenNow(t.app)];
    if (mode !== "missing") await t.loaded();
    const then = [t.ears.said(), seenNow(t.app)];
    console.log("A2", os, mode, stay, JSON.stringify({ under, after, then }));
    expect([under, after, then]).toEqual([[0, 0, false], [1, true], [1, true]]);
    t.app.unmount();
  });
  test(`A3 ${os} ${mode}: said on the bare screen, then a cover comes and goes, then a tab`, async () => {
    begin(os);
    const t = await rebuilt(os, mode);
    t.post.resolve(ok());
    await t.app.pass(1000);
    const said = [t.ears.said(), seenNow(t.app)];
    await cover(t.q, t.app);
    await press(t.app, "Not now");
    const after = [t.ears.said(), seenNow(t.app)];
    let gone: unknown = null;
    if (mode !== "missing") {
      await t.loaded();
      await press(t.app, "Requests");
      gone = [t.ears.said(), seenNow(t.app)];
      await press(t.app, "Friends");
      expect([t.ears.said(), seenNow(t.app)]).toEqual([1, false]);
    }
    console.log("A3", os, mode, JSON.stringify({ said, after, gone }));
    expect([said, after]).toEqual([[1, true], [1, true]]);
    if (gone !== null) expect(gone).toEqual([1, false]);
    t.app.unmount();
  });
}

test.each(BOTH)("A4 %s: accepted while the person is suspended (no screen of the app is there), then lifted", async (os) => {
  begin(os);
  const { ears, q } = await start(os);
  const post = await sendAndBack(q, q.app);
  const box = boxOf(q);
  await bar(q, q.app);
  post.resolve(ok());
  await q.app.pass(3000);
  const during = [ears.said(), JSON.stringify((box as never as { getWaitingThanks?: () => unknown }).getWaitingThanks?.() ?? null)];
  await lift(q, q.app);
  await q.app.pass(3000);
  console.log("A4", os, JSON.stringify({ during, after: [ears.said(), seenNow(q.app)], unsent: box.getSnapshot().length }));
  q.app.unmount();
});

test.each(BOTH)("A5 %s: waits beside a form, suspended, lifted, suspended again at once after it was said", async (os) => {
  begin(os);
  const { ears, q } = await start(os);
  const post = await sendAndBack(q, q.app);
  await press(q.app, "Report message", 1);
  post.resolve(ok());
  await q.app.pass();
  const beside = [ears.said(), seenNow(q.app)];
  await bar(q, q.app);
  const barred = [ears.said(), ears.underCover(), seenNow(q.app)];
  await lift(q, q.app);
  const lifted = [ears.said(), seenNow(q.app)];
  await bar(q, q.app);
  await lift(q, q.app);
  const again = [ears.said(), seenNow(q.app)];
  console.log("A5", os, JSON.stringify({ beside, barred, lifted, again }));
  expect([beside, barred, lifted, again]).toEqual([[0, false], [0, 0, false], [1, true], [1, false]]);
  q.app.unmount();
});

test.each(BOTH)("A6 %s: unsaid under the delete screen (which builds the app anew), then kept", async (os) => {
  begin(os);
  const t = await rebuilt(os, "held");
  await press(t.app, "Sign out on this phone");
  const words = t.app.text();
  const toDelete = t.app.drawn().find(({ type, props, words: w }) => typeof type === "string" && typeof props.onClick === "function" && /delete/i.test(w));
  if (toDelete === undefined) throw new Error(words);
  await press(t.app, toDelete.words);
  t.post.resolve(ok());
  await t.app.pass(3000);
  const under = [t.ears.said(), t.ears.underCover(), seenNow(t.app)];
  const keep = t.app.drawn().filter(({ type, props }) => typeof type === "string" && typeof props.onClick === "function").map((one) => one.words || String(one.props["accessibilityLabel"]));
  const label = keep.find((one) => /keep|back|stay|not now/i.test(one));
  if (label === undefined) throw new Error(JSON.stringify(keep));
  await press(t.app, label);
  const after = [t.ears.said(), seenNow(t.app)];
  await t.loaded();
  console.log("A6", os, label, JSON.stringify({ under, after, then: [t.ears.said(), seenNow(t.app)] }));
  expect([under, after]).toEqual([[0, 0, false], [1, true]]);
  t.app.unmount();
});

const STORED = "This phone could not save your sign-in.";
test.each(BOTH)("A7 %s: the storage notice through waiting, setup, tabs, chat: always there once, and gone when it is over", async (os) => {
  begin(os);
  const real = kit.Notice;
  let built = 0;
  jest.spyOn(kit, "Notice").mockImplementation(function Count(props) {
    React.useEffect(() => { if (props.text === STORED) built += 1; }, []);
    return React.createElement(real, props);
  });
  const q = await phoneApp();
  q.app.unmount();
  const profile = deferred<Response>();
  const good = q.answers.get(PROFILE)!;
  q.answers.set(PROFILE, () => profile.promise);
  let put!: (line: string | null) => void;
  const state = q.owner.auth.getView().state as { session: never };
  function Host() {
    const [line, set] = React.useState<string | null>(STORED);
    put = set;
    return React.createElement(SignedInApp, { api: q.owner.api, session: state.session, wsOrigin: ORIGINS.ws, onSignOut: () => undefined, notice: line, scope: q.owner.scopes.current()!, environment: "test" } as never);
  }
  const app: Mounted = mount(React.createElement(Host));
  await app.pass();
  const times = () => app.text().split(STORED).length - 1;
  const out: unknown[] = [["waiting", times(), built]];
  profile.resolve(missing());
  await app.pass();
  out.push(["setup", app.text().includes("Set up your profile"), times(), built]);
  q.answers.set("PUT /v1/me/profile", good);
  await press(app, "English");
  await press(app, "Save profile");
  out.push(["tabs", action(app, "Find friends") !== undefined, times(), built]);
  put(null);
  await app.pass();
  out.push(["over", times()]);
  put(STORED);
  await app.pass();
  q.data("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: CARD.accountId, friendHandle: CARD.handle, since: "2026-12-01T10:00:00.000Z" }] });
  await q.online();
  await app.pass();
  out.push(["chat", await openTile(app), times(), built]);
  put(null);
  await app.pass();
  out.push(["over", times()]);
  console.log("A7", os, JSON.stringify(out), JSON.stringify(app.problems.slice(0, 3)));
  app.unmount();
});
