// Review only (F8b, O): orders by hand that the round-1 files do not hold.
import { M2, world } from "./world";

jest.mock("react", () =>
  (jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim") as { shimmedReact: (real: object) => object }).shimmedReact(jest.requireActual("react")),
);
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const W = "He wrote this to me.";
const V = "Something quite different.";
void M2;
const held = (box: object) => JSON.stringify(Object.entries(box).filter(([, v]) => v instanceof Map || v instanceof Set).map(([k, v]) => [k, [...(v as Map<unknown, unknown>)]]).filter(([, v]) => (v as unknown[]).length > 0));
const typeIn = (t: ReturnType<typeof world>, at: "profile" | "m1" | "chat" | "m2", ...words: string[]) => {
  const form = t.form(at); form.open(); for (const one of words) form.type(one); form.leave();
};

test("N1: inherited words sent; the other form holds other words at the 204 and the same ones after it", async () => {
  const t = world();
  typeIn(t, "profile", W);
  const m1 = t.form("m1"); m1.open(); m1.press("Send report"); await t.late(); m1.leave();
  typeIn(t, "profile", V);
  await t.answer(0, "ok");
  typeIn(t, "profile", W);
  const next = t.form("m1"); next.open();
  console.log("N1", JSON.stringify({ m1: next.words(), sendable: next.sendable() }));
  expect(next.words()).toBe("");
});

test("N2: inherited, sent, 'Close' in the box, the words put down again elsewhere, late 204, opened again", async () => {
  const t = world();
  typeIn(t, "profile", W);
  const m1 = t.form("m1"); m1.open(); m1.press("Send report"); await t.late(); m1.leave();
  t.box.dismiss(t.person);
  typeIn(t, "profile", V, W);
  await t.answer(0, "ok");
  expect([t.draft("m1"), t.draft("profile"), t.box.draft(t.person)]).toEqual(["", W, W]);
});

test("N3: another message's form is open with the inherited words at the 204: it keeps them, the sender is empty", async () => {
  const t = world();
  typeIn(t, "m1", W);
  const m1 = t.form("m1"); m1.open(); m1.press("Send report"); await t.late(); m1.leave();
  const m2 = t.form("m2"); m2.open();
  expect(m2.words()).toBe(W);
  await t.answer(0, "ok");
  expect([m2.words(), t.draft("m1")]).toEqual([W, ""]);
});

test("N4: the receipt of a report without words leaves words typed since alone", async () => {
  const t = world();
  const m1 = t.form("m1"); m1.open(); m1.press("Send report"); await t.late(); m1.type(V); m1.leave();
  t.box.dismiss(t.person);
  await t.answer(0, "ok");
  expect([t.draft("m1"), t.box.draft(t.person)]).toEqual([V, V]);
});

test("N5: after the receipt new words in the sending form can be typed, kept and sent", async () => {
  const t = world();
  typeIn(t, "profile", W);
  const m1 = t.form("m1"); m1.open(); m1.press("Send report"); await t.answer(0, "ok"); m1.leave();
  const next = t.form("m1"); next.open(); next.type(V);
  expect([next.words(), next.sendable(), t.draft("profile")]).toEqual([V, true, W]);
});

test.each(["broken", "refused", "none"] as const)("S2: 'Try again' is under way at the sign-out, then %s: nothing of the words is left", async (how) => {
  const t = world();
  const form = t.form("chat"); form.open(); form.type(W); form.press("Send report");
  await t.late(); form.leave();
  void t.box.retry(t.person); await t.flush();
  expect(t.replies).toHaveLength(2);
  t.box.close();
  expect(held(t.box)).not.toContain(W);
  if (how === "none") await t.late(); else await t.answer(1, how);
  await t.flush();
  console.log("S2", how, held(t.box));
  expect(held(t.box)).not.toContain(W);
});

test("N6: inherited words sent; the other form holds other, unsent words at the 204: they stay to be seen", async () => {
  const t = world();
  typeIn(t, "profile", W);
  const m1 = t.form("m1"); m1.open(); m1.press("Send report"); await t.late(); m1.leave();
  typeIn(t, "profile", V);
  expect(t.draft("m1")).toBe(V);
  await t.answer(0, "ok");
  expect([t.draft("m1"), t.draft("profile"), t.box.draft(t.person)]).toEqual([V, V, V]);
});
