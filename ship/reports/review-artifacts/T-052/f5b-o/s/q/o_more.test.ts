// Review O: a new sign-in while the old one's question is out (662); Close at the real card (579); a refresh skipped with a dropped page (497, 416).
import React from "react";
import { app, fakes, unfake, press, turn, deferred, jsonResponse } from "../a10/app";
import { mount } from "../a10/mount";
import { AuthController } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/authController";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { ScopeOwner } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/sync/sessionScope";
import { EventBus } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/events/bus";
import { SafetyOutbox } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { SafetyPanel } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { PracticeReport } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { memoryStorage, sessionOf } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { FakeClock } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, INSTALL_ID, ME } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: ({ children }: any) => children }));
beforeEach(() => fakes("android"));
afterEach(() => unfake());
const flush = async () => { for (let k = 0; k < 6; k += 1) await new Promise((r) => setImmediate(r)); };
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
type Held = ReturnType<typeof deferred<Response>>;

test("N1 a doubt of the new sign-in while the old sign-in's question is still out is not forgotten", async () => {
  const clock = new FakeClock(); const day = 86_400_000; const year = () => new Date(clock.now() + 365 * day).toISOString();
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify({ ...sessionOf("A", ME), expiresAt: year() }) }), () => INSTALL_ID);
  const asked: string[] = []; const b = { ...sessionOf("B", ME), expiresAt: year() };
  const auth = new AuthController(store, async () => b as never, (() => new Date(clock.now())) as never, new ScopeOwner({ forSession: () => ({}) } as never, () => undefined), {
    api: { renewSession: async () => ({ expiresAt: year() }), deleteSession: async () => undefined, accountStatus: (token: string) => { asked.push(token === b.sessionToken ? "B" : "A"); return token === b.sessionToken ? Promise.resolve({ status: "suspended", until: null, reason: "rules" }) : new Promise(() => undefined); } } as never,
    schedule: clock.setTimer, monotonicNow: clock.now, chance: () => 0.5 });
  await auth.load(); await flush(); void auth.checkAccount(); await flush(); await auth.signOut(); await flush();
  await auth.register({ handle: "new_fox", declaredAdult: true, acceptedTerms: true } as never); await flush();
  if (auth.getView().state.kind !== "signedIn") { console.log("NOT signed in", auth.getView()); }
  const old = auth.currentAsked(); auth.connectionAccepted(); auth.suspended(b.sessionToken, old); await flush();
  for (let ms = 0; ms < 180_000; ms += 500) { clock.advance(500); await flush(); if (auth.getView().barred !== null) { console.log("barred after", ms); break; } }
  const barred = auth.getView().barred !== null; console.log("state", auth.getView().state.kind, "asked", asked, "barred", barred);
  auth.suspended(b.sessionToken, auth.currentAsked()); await flush(); console.log("the next refused request bars:", auth.getView().barred !== null); expect(barred).toBe(true);
});

const input = (s: any) => s.hosts().find((h: any) => typeof h.props.onChangeText === "function")!.props as any;
test("C1 words about a message are still there after Close at the request's card, whose form shows other words", async () => {
  const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() } as never, new EventBus()); const api = { report: jest.fn(), block: jest.fn() } as never;
  const message = async (id: string, words?: string) => { const s = mount(React.createElement(SafetyPanel as any, { api, outbox, openOnly: true, onBlocked: () => undefined, target: { accountId: FRIEND, context: "chat", messageId: id } })); await turn(); const shown = input(s).value; if (words !== undefined) { input(s).onChangeText(words); await turn(); } s.render(null); await turn(); return shown; };
  await message("m1", "about message one"); await message("m2", "about message two");
  const s = mount(React.createElement(PracticeReport as any, { reporting: { api, outbox, blockPeer: async () => "ok", open: null, set: () => undefined }, reported: { requestId: "tlk_1", accountId: FRIEND, name: "calm_fox" }, covered: () => false })); await turn();
  (s.button("Report")!.props as any).onClick(event); await turn(); const card = input(s).value; (s.button("Close")!.props as any).onClick(event); await turn(); s.render(null);
  const one = await message("m1"); const two = await message("m2"); console.log("the card showed", JSON.stringify(card), "| after Close: m1", JSON.stringify(one), "m2", JSON.stringify(two)); expect(one).toBe("about message one");
});

test("P1 a return while Browse and Show more are out is made up after the page was dropped", async () => {
  const a = await app(); const reads: { line: string; held: Held }[] = []; a.good("GET /v1/friendships", { items: [] }); let hold = false; let n = 0; const C = (x: string) => ({ accountId: `acct_${x.repeat(22)}`, handle: `h_${x.toLowerCase()}`, languages: ["en"], interests: ["music"] });
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line: string) => (line.startsWith("GET /v1/discovery") ? () => { n += 1; if (!hold) return jsonResponse({ items: [C("A"), C("B")], nextCursor: "c1" }); const held = deferred<Response>(); reads.push({ line, held }); return held.promise; } : get(line));
  const s = await a.start(); try {
    await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse"); hold = true; await press(s, "Browse"); await press(s, "Show more"); await a.online(); await turn(); const before = n;
    reads[0]!.held.resolve(jsonResponse({ items: [C("N"), C("A")], nextCursor: "c2" })); await turn(); await turn(); reads[1]!.held.resolve(jsonResponse({ items: [C("D")], nextCursor: null })); await turn(); await turn(); await turn();
    console.log("readings before", before, "after", n, "shown", s.text().match(/h_[a-z]/g)); const made = n; await a.online(); await turn(); console.log("the next return reads", n - made); expect(made).toBeGreaterThan(before);
  } finally { s.render(null); }
});
