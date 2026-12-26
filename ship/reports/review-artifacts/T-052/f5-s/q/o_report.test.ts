// Review O (579, 661): words and thanks in the whole app; then Close at the card and at the ended call on the real outbox.
import { AccessibilityInfo, Platform } from "react-native";
import { begin, end, step, FRIENDS } from "../hij/phone2";
import { FRIEND, jsonResponse, no } from "../hij/app";
import { FRIENDSHIP } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { SafetyOutbox, cardPlace, callPlace } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { EventBus } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/events/bus";
import { chat, WORDS, REPORTS } from "./eyes";

beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.3); });
afterEach(() => { end(); });
const THANKS = "Thanks, we received your report.";
const OTHER = "acct_" + "Q".repeat(22);
type C = Awaited<ReturnType<typeof chat>>;
const count = (c: C) => c.e.texts().filter((one) => one === THANKS).length;
const open = async (c: C, i: number) => { await c.e.tap("Report message", i); await step(650); };
const back = async (c: C) => { await step(650); await c.e.tap("Back"); await step(650); };
const value = (c: C) => c.e.field(WORDS)?.props.value;
const send = async (c: C, ms = 3000) => { c.t.w.wait.set(REPORTS, ms); await c.e.tap("Harassment"); await c.e.tap("Send report"); };
const two = async () => {
  const c = await chat();
  c.t.w.special.set(FRIENDS, () => jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }, { id: "fshp_" + "Q".repeat(22), friend: OTHER, friendHandle: "slow_hare", since: "2026-12-02T10:00:00.000Z" }] }));
  await c.t.front(); await step(7000); return c;
};

test("D1 three messages and the form without message keep their own words, in any order of opening", async () => {
  const c = await chat();
  for (const i of [0, 1, 2]) { await open(c, i); await c.e.type(WORDS, `words ${i}`); await back(c); }
  await c.e.tap("Report"); await step(650); const noMessage = value(c); await c.e.type(WORDS, "words none"); await c.e.tap("Report"); await step(20);
  const seen: unknown[] = [];
  for (const i of [2, 0, 1]) { await open(c, i); seen.push(value(c)); await back(c); }
  await c.e.tap("Report"); await step(650); seen.push(value(c));
  console.log("form without message opened with", noMessage, "; then", seen);
  expect(seen).toEqual(["words 2", "words 0", "words 1", "words none"]); c.done();
});
test("D2 m1 sent slowly, m2 opened meanwhile with the words of m1 and edited: words of m2 stay, m1 is empty", async () => {
  const c = await chat(); await open(c, 0); await c.e.type(WORDS, "first"); await send(c, 3000); await back(c);
  await open(c, 1); const shown = value(c); await c.e.type(WORDS, "first and second"); await step(4000);
  console.log("m2 opened with", shown, "after success", value(c), "thanks beside the open form", count(c));
  expect(value(c)).toBe("first and second"); await back(c); await open(c, 0); expect(value(c)).toBe(""); expect(c.reports()).toHaveLength(1); c.done();
});
test("D3 sent words do not come back in a third form", async () => {
  const c = await chat(); await open(c, 0); await c.e.type(WORDS, "first"); await send(c, 3000); await back(c); await open(c, 1); await step(4000);
  const m2 = value(c); await back(c); await open(c, 2); console.log("after m1 was received: m2 shows", m2, "m3 shows", value(c)); c.done();
});
test("D4 the form without message is sent while m2 shows its words unedited", async () => {
  const c = await chat(); await c.e.tap("Report"); await step(650); await c.e.type(WORDS, "none words"); await send(c, 3000);
  await open(c, 1); const before = value(c); await step(4000); console.log("m2 before", before, "after", value(c), "thanks", count(c)); await back(c); console.log("thanks after leaving m2", count(c)); c.done();
});
test("D5 a refused and a lost report keep the words", async () => {
  for (const answer of [() => no(400, "invalid_request"), () => no(500, "internal")]) {
    const c = await chat(); c.t.w.special.set(REPORTS, answer); await open(c, 0); await c.e.type(WORDS, "kept"); await send(c, 500); await step(1500); const now = value(c); await back(c); await open(c, 0);
    console.log("after failure", now, "reopened", value(c)); expect(value(c)).toBe("kept"); c.done();
  }
});
test("D6 after sign-out nothing is left in the outbox (new sign-in is a new outbox)", () => {
  const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() } as never, new EventBus());
  outbox.setDraftFor(FRIEND as never, "chat\0m1", "x"); outbox.close(); outbox.setDraftFor(FRIEND as never, "chat\0m2", "y");
  expect([outbox.draftFor(FRIEND as never, "chat\0m1"), outbox.draftFor(FRIEND as never, "chat\0m2"), outbox.draft(FRIEND as never)]).toEqual(["", "", ""]);
});
test.each([["card", cardPlace("r1"), "profile\0"], ["ended call", callPlace("c1"), "call\0"]])("D7 Close at the %s gives up only the words of its own form", (_what, place, scope) => {
  const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() } as never, new EventBus()); const P = FRIEND as never;
  outbox.setDraftFor(P, "chat\0m1", "about message one"); outbox.setDraftFor(P, "chat\0m2", "about message two");
  outbox.setDraftFor(P, scope, "typed at the card"); outbox.draftShownAt(P, place);
  outbox.giveUpDraft(P, place);
  console.log(`${_what}: m1`, JSON.stringify(outbox.draftFor(P, "chat\0m1")), "m2", JSON.stringify(outbox.draftFor(P, "chat\0m2")), "own", JSON.stringify(outbox.draftFor(P, scope)));
  expect([outbox.draftFor(P, "chat\0m1"), outbox.draftFor(P, "chat\0m2")]).toEqual(["about message one", "about message two"]);
});

test("T1 form left, still in the chat: thanks once; gone after leaving the chat; not on the next tabs", async () => {
  const c = await chat(); await open(c, 0); await c.e.type(WORDS, "a"); await send(c, 3000); await back(c); await step(3000);
  const inChat = count(c); await c.e.tap("Back"); await step(700); const after = count(c); await c.e.tap("Settings"); await step(50);
  console.log("in chat", inChat, "friends", after, "settings", count(c)); expect([inChat, after, count(c)]).toEqual([1, 0, 0]); c.done();
});
test.each(["Friends", "Find friends", "Requests", "Settings"])("T2 received while on %s: once there, and again for a second report", async (tab) => {
  const c = await chat(); await open(c, 0); await c.e.type(WORDS, "a"); await send(c, 5000); await back(c); await c.e.tap("Back"); await step(700); await c.e.tap(tab); await step(5000);
  const first = count(c); await c.e.tap("Settings"); await step(20); await c.e.tap("Friends"); await step(50); const gone = count(c);
  await c.e.tap("calm_fox"); await step(700); await open(c, 1); await c.e.type(WORDS, "b"); await send(c, 3000); await back(c); await step(3000);
  console.log(tab, "first", first, "moved", gone, "second", count(c), "reports", c.reports().length); expect([first, gone, count(c)]).toEqual([1, 0, 1]); c.done();
});
test("T3 received while another person's form is open, untouched: hidden, said when it closes; with typing in between?", async () => {
  for (const typing of [false, true]) {
    const c = await two(); await open(c, 0); await c.e.type(WORDS, "a"); await send(c, 5000); await back(c); await c.e.tap("Back"); await step(300);
    await c.e.tap("slow_hare"); await step(700); await c.e.tap("Report"); await step(700); await step(4000); const beside = count(c);
    if (typing) await c.e.type(WORDS, "about the hare");
    await c.e.tap("Report"); await step(100);
    console.log("typing", typing, "beside", beside, "after closing", count(c), "words shown", c.reports().length); expect(beside).toBe(0); c.done();
  }
});
test("T4 the same form left open: said once, by the form", async () => {
  const c = await chat(); await c.e.tap("Report"); await step(650); await c.e.type(WORDS, "a"); await send(c, 2000); await step(2500); const one = count(c);
  expect(one).toBe(1); c.done();
});
test("T5 a lost answer, then the late success while the same form stands: thanks once", async () => {
  const c = await chat(); await c.e.tap("Report"); await step(650); await c.e.type(WORDS, "a"); await send(c, 25_000); await c.t.run(16_000); const failed = c.e.text().includes("Thanks"); await c.t.run(12_000);
  console.log("thanks before", failed, "after", count(c), "form", value(c), "| tail", c.e.texts().slice(-6)); c.done();
});
test.each(["ios", "android"])("T6 is the late thanks spoken on %s", async (os) => {
  const c = await chat(); const real = Platform.OS; (Platform as any).OS = os;
  try {
    const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    const plain = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
    await open(c, 0); await c.e.type(WORDS, "a"); await send(c, 3000); await back(c); said.mockClear(); plain.mockClear(); await step(3000);
    const live: unknown[] = []; const walk = (host: any, inLive: boolean): void => { if (typeof host === "string") return; const now = inLive || (host.props.accessibilityLiveRegion ?? "none") !== "none"; if (c.t.s.words(host).trim() === THANKS && host.children.every((x: any) => typeof x === "string" || x.type === "#text")) live.push(now); host.children.forEach((x: any) => walk(x, now)); };
    c.t.s.hosts()[0]!.children.forEach((x: any) => walk(x, false));
    console.log(os, "drawn", count(c), "announced", said.mock.calls.length + plain.mock.calls.length, "in a live region", live);
  } finally { (Platform as any).OS = real; c.done(); }
});
