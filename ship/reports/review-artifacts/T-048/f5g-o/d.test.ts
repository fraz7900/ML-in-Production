// Review only (F5f, O): D1 a receipt that waits under a cover while the screen beneath changes (chat <-> tabs, the branch whose key
// no test holds); D2 a receipt and a move in one tick; D3 the thanks stands while the profile that loads opens the tabs, then a chat.
import { action, begin, end, press, REPORT, deferred, type Mounted } from "./saved/remount"; // first: one React for all
import { boxOf, broken, cover, ok, openTile, PROFILE, seenNow, sendAndBack, start } from "./hand";

afterEach(() => end());
const systems = ["ios", "android"] as const;
const clean = (app: Mounted) => expect(app.problems.filter((one) => !one.includes("act("))).toEqual([]);

test.each(systems)("D1 waits under a cover, the chat beneath is left by itself (%s)", async (os) => {
  begin(os);
  const { ears, q } = await start(os);
  const post = await sendAndBack(q, q.app);
  await q.app.pass(31000);
  expect(await cover(q, q.app)).toBe(true);
  post.resolve(ok());
  await q.app.pass();
  expect([ears.said(), ears.underCover()]).toEqual([0, 0]);
  // Beneath the cover the chat goes away: the screen's own Back, which a hand could not reach.
  const back = q.app.drawn().filter(({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes("Back"));
  console.log("D1 backs beneath", back.length);
  if (back.length > 0) { back[0]!.props.onClick!({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} }); await q.app.pass(); }
  expect([ears.said(), ears.underCover()]).toEqual([0, 0]);
  await press(q.app, "Not now");
  expect([ears.said(), ears.underCover(), ears.filledFromStart(), seenNow(q.app)]).toEqual([1, 0, 0, true]);
  clean(q.app);
  q.app.unmount();
});

test.each(systems.flatMap((os) => (["answer first", "move first"] as const).map((how) => ({ os, how }))))("D2 receipt and Back in one tick ($os, $how)", async ({ os, how }) => {
  begin(os);
  const { ears, q } = await start(os);
  const post = await sendAndBack(q, q.app);
  await q.app.pass(31000);
  if (how === "answer first") post.resolve(ok());
  const back = action(q.app, "Back") as unknown as { props?: { onClick?: (e: unknown) => void } } | undefined;
  console.log("D2 has back", back !== undefined);
  const moving = press(q.app, "Back");
  if (how === "move first") post.resolve(ok());
  await moving;
  await q.app.pass();
  console.log("D2", os, how, JSON.stringify({ said: ears.said(), spoken: ears.spoken(), fills: ears.fills(), seen: seenNow(q.app), waits: boxOf(q).getWaitingThanks() }));
  expect(ears.said()).toBe(1);
  clean(q.app);
  q.app.unmount();
});

test.each(systems)("D3 said on the failed profile, stays on the tabs, goes with the first chat (%s)", async (os) => {
  begin(os);
  const { ears, q } = await start(os);
  const good = q.answers.get(PROFILE)!;
  const post = await sendAndBack(q, q.app);
  await q.app.pass(31000);
  q.answers.set(PROFILE, broken);
  q.app.unmount();
  const app = q.rebuild();
  await app.pass();
  post.resolve(ok());
  await app.pass();
  expect([ears.said(), seenNow(app)]).toEqual([1, true]);
  q.answers.set(PROFILE, good);
  await press(app, "Try again");
  expect([ears.said(), seenNow(app)]).toEqual([1, true]);
  await openTile(app);
  expect([ears.said(), seenNow(app), action(app, "Report message") !== undefined]).toEqual([1, false, true]);
  await press(app, "Back");
  expect([ears.said(), seenNow(app)]).toEqual([1, false]);
  clean(app);
  app.unmount();
});
void REPORT; void deferred;
