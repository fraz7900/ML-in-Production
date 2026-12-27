// Review only (F8, O): orders by hand. Each states what must be true at the head; run with FAULT=base964 for the base.
import { M1, world, type PlaceName } from "./world";

jest.mock("react", () =>
  (jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim") as { shimmedReact: (real: object) => object }).shimmedReact(jest.requireActual("react")),
);
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const W = "He wrote this to me.";
const V = "Something quite different.";
void M1;

const sent = async (at: PlaceName, words = W) => {
  const t = world();
  const form = t.form(at);
  form.open();
  form.type(words);
  form.press("Send report");
  expect(t.replies).toHaveLength(1);
  return { t, form };
};
const PLACES: PlaceName[] = ["chat", "profile", "m1", "call1"];

describe("the record is gone before the last answer", () => {
  test.each(PLACES)("R1 %s: out of time, left, 'Close' in the box, same words typed again in the same form, late 204", async (at) => {
    const { t, form } = await sent(at);
    await t.late();
    form.leave();
    t.box.dismiss(t.person);
    expect(t.draft(at)).toBe("");
    const next = t.form(at);
    next.open();
    next.type(W);
    await t.answer(0, "ok");
    next.leave();
    const again = t.form(at);
    again.open();
    console.log("R1", at, JSON.stringify({ shown: again.words(), sendable: again.sendable() }));
    expect([again.words(), t.draft(at)]).toEqual(["", ""]);
  });
  test.each(PLACES)("R2 %s: 'Try again' under way, 'Close', same words typed again, 204", async (at) => {
    const { t, form } = await sent(at);
    await t.answer(0, "broken");
    form.leave();
    const retry = t.box.retry(t.person);
    expect(t.replies).toHaveLength(2);
    t.box.dismiss(t.person);
    const next = t.form(at);
    next.open();
    next.type(W);
    await t.answer(1, "ok");
    await retry;
    next.leave();
    expect(t.draft(at)).toBe("");
  });
  test.each(PLACES)("R3 %s: sent twice, first late 204, same words typed again, second 204", async (at) => {
    const { t, form } = await sent(at);
    await t.late();
    form.press("Send report");
    expect(t.replies).toHaveLength(2);
    await t.answer(0, "ok");
    form.leave();
    const next = t.form(at);
    next.open();
    next.type(W);
    await t.answer(1, "ok");
    expect(t.draft(at)).toBe("");
  });
});

describe("a space added, nothing typed again", () => {
  const touched = async (at: PlaceName) => {
    const { t, form } = await sent(at);
    await t.late();
    form.type(`${W} `); // one more space: the same words for the server
    form.leave();
    t.box.dismiss(t.person);
    return t;
  };
  test.each(PLACES)("R4a %s: out of time, a space added, left, 'Close' in the box", async (at) => {
    const t = await touched(at);
    expect(t.draft(at)).toBe("");
  });
  test.each(PLACES)("R4b %s: as R4a, then the late 204: the accepted words cannot be sent again", async (at) => {
    const t = await touched(at);
    await t.answer(0, "ok");
    const next = t.form(at);
    next.open();
    console.log("R4b", at, JSON.stringify({ shown: next.words(), sendable: next.sendable() }));
    if (next.words() !== "") next.press("Send report");
    expect([next.words(), t.replies.map(({ body }) => body.text)]).toEqual(["", [W]]);
  });
});

describe("inherited words", () => {
  test("I1: typed on the profile, sent from the message's form as inherited, late 204: gone as fallback", async () => {
    const t = world();
    const profile = t.form("profile");
    profile.open(); profile.type(W); profile.leave();
    const m1 = t.form("m1");
    m1.open();
    expect(m1.words()).toBe(W);
    m1.press("Send report");
    await t.late();
    await t.answer(0, "ok");
    console.log("I1", JSON.stringify({ m1: t.draft("m1"), profile: t.draft("profile"), person: t.box.draft(t.person) }));
    expect([t.draft("m1"), t.box.draft(t.person)]).toEqual(["", ""]);
  });
  test("I2: as I1, the same words typed again on the profile before the late 204: what the message's form shows then", async () => {
    const t = world();
    const profile = t.form("profile");
    profile.open(); profile.type(W); profile.leave();
    const m1 = t.form("m1");
    m1.open();
    m1.press("Send report");
    await t.late();
    m1.leave();
    const back = t.form("profile");
    back.open(); back.type(""); back.type(W); back.leave();
    await t.answer(0, "ok");
    const next = t.form("m1");
    next.open();
    console.log("I2", JSON.stringify({ m1: next.words(), sendable: next.sendable(), profile: t.draft("profile") }));
    expect(t.draft("profile")).toBe(W);
    expect(next.words()).toBe("");
  });
});

describe("words typed and not sent stay", () => {
  test.each(PLACES)("L1 %s: changed while on its way, in time 204, left and opened again", async (at) => {
    const { t, form } = await sent(at);
    form.type(V);
    await t.answer(0, "ok");
    form.leave();
    const next = t.form(at);
    next.open();
    expect([next.words(), next.sendable()]).toEqual([V, true]);
  });
  test.each(PLACES)("L2 %s: refused, changed, left, 'Close' in the box", async (at) => {
    const { t, form } = await sent(at);
    await t.answer(0, "refused");
    form.type(V);
    form.leave();
    t.box.dismiss(t.person);
    expect(t.draft(at)).toBe(V);
  });
  test.each(PLACES)("L3 %s: 761, the changed words are sent and thanked, then nothing is left", async (at) => {
    const { t, form } = await sent(at);
    await t.late();
    form.type(V);
    await t.answer(0, "ok");
    expect([form.words(), form.sendable()]).toEqual([V, true]);
    form.press("Send report");
    expect(t.replies[1]!.body.text).toBe(V);
    await t.answer(1, "ok");
    expect([t.draft(at), t.box.getSnapshot().length]).toEqual(["", 0]);
  });
  test.each(PLACES)("L4 %s: 761, changed and changed back after the late 204 cannot be sent twice", async (at) => {
    const { t, form } = await sent(at);
    await t.late();
    form.type(V);
    await t.answer(0, "ok");
    form.type(W);
    expect(form.sendable()).toBe(false);
  });
  test.each(PLACES)("L5 %s: words added to a report sent without any, late 204", async (at) => {
    const { t, form } = await sent(at, "");
    await t.late();
    form.type(V);
    await t.answer(0, "ok");
    expect([form.words(), form.sendable()]).toEqual([V, true]);
  });
});

describe("thanks from a call", () => {
  const countThanks = (t: ReturnType<typeof world>) => {
    const ids = new Set<number>();
    t.box.subscribe(() => { const w = t.box.getWaitingThanks(); if (w !== null) ids.add(w.id); });
    return () => ids.size;
  };
  test("T1: in time, form still there: the form says it, the session holds none", async () => {
    const { t, form } = await sent("call1");
    const waiting = countThanks(t);
    await t.answer(0, "ok");
    expect([form.thanked(), waiting()]).toEqual([true, 0]);
  });
  test.each(["call1", "chat"] as const)("T2 %s: form gone, in time: exactly one waits", async (at) => {
    const { t, form } = await sent(at);
    const waiting = countThanks(t);
    form.leave();
    await t.answer(0, "ok");
    expect(waiting()).toBe(1);
  });
  test.each(["call1", "chat"] as const)("T3 %s: form gone, a second form of the same place is open: one of them says it", async (at) => {
    const { t, form } = await sent(at);
    const waiting = countThanks(t);
    form.leave();
    const next = t.form(at);
    next.open();
    await t.answer(0, "ok");
    console.log("T3", at, JSON.stringify({ form: next.thanked(), waiting: waiting() }));
    expect((next.thanked() ? 1 : 0) + waiting()).toBe(1);
  });
  test.each(["call1", "chat"] as const)("T4 %s: sent twice, gone, late 204 then 500: one", async (at) => {
    const { t, form } = await sent(at);
    await t.late();
    form.press("Send report");
    const waiting = countThanks(t);
    form.leave();
    await t.answer(0, "ok");
    await t.answer(1, "broken");
    expect(waiting()).toBe(1);
  });
  test.each(["call1", "chat"] as const)("T5 %s: sent twice, gone, two real 204s: how many (measured, not judged)", async (at) => {
    const { t, form } = await sent(at);
    await t.late();
    form.press("Send report");
    const waiting = countThanks(t);
    form.leave();
    await t.answer(0, "ok");
    await t.answer(1, "ok");
    console.log("T5", at, waiting());
    expect([1, 2]).toContain(waiting());
  });
  test("T6: a Block from a call's form that is gone: seen, no thanks", async () => {
    const t = world();
    const form = t.form("call1");
    const heard: unknown[] = [];
    t.box.onSent((request, unseen) => heard.push([request.kind, unseen]));
    form.press("Block");
    form.leave();
    await t.answer(0, "ok");
    expect([heard, t.box.getWaitingThanks()]).toEqual([[["block", false]], null]);
  });
});

test("S1: nothing of the words is held after every report has ended, nor after a sign-out", async () => {
  const held = (box: object) => JSON.stringify(Object.values(box).filter((v) => v instanceof Map || v instanceof Set).map((v) => [...(v as Map<unknown, unknown>)]));
  for (const end of ["late", "close", "retry", "call"] as const) {
    const { t, form } = await sent(end === "call" ? "call1" : "chat");
    await t.late();
    if (end === "call") t.closeCall("call1");
    form.leave();
    if (end === "late") await t.answer(0, "ok");
    if (end === "close") t.box.dismiss(t.person);
    if (end === "retry") { const run = t.box.retry(t.person); await t.answer(1, "ok"); await run; }
    console.log("S1", end, held(t.box).includes(W));
    expect(held(t.box)).not.toContain(W);
  }
  const t = world();
  const form = t.form("chat");
  form.open();
  form.type(W);
  form.press("Send report"); // on its way at the sign-out
  expect(held(t.box)).toContain(W);
  t.box.close();
  expect(held(t.box)).not.toContain(W);
  await t.late();
  await t.answer(0, "ok");
  expect(held({ ...t.box, written: undefined })).not.toContain(W);
});
