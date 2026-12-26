// Review only (F5, O): what stands in a live line when it is first drawn; the practice card about a friend; the slow farewell.
import { action, begin, deferred, ears, end, FRIEND, jsonResponse, LIST, live, ME, mount, OFFER, phoneApp, press, React, request, SEND, THANKS, WARNING, REPORT, CARD } from "./phone";
import { Text } from "react-native";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { PracticeReport } from "../../projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { LateReportThanks, SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { Notice } from "../../projects/yaarian/apps/mobile/src/ui/kit";
import { CoveredContext } from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
import { SafetyOutbox } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
afterEach(() => end());

test("M1 Android: the warning that joins an open Block question, against the thanks", async () => {
  begin("android"); let set!: (v: boolean) => void; const api = { block: jest.fn(), report: jest.fn() } as never;
  function Host() { const [loses, change] = React.useState(false); set = change; return React.createElement(SafetyPanel, { api, target: { accountId: FRIEND, context: "profile" }, onBlocked: jest.fn(), losesChat: loses }); }
  const app = mount(React.createElement(Host));
  try {
    await press(app, "Block"); const before = live(app);
    set(true); const steps: string[] = [];
    for (let k = 0; k < 12; k += 1) { await Promise.resolve(); steps.push(JSON.stringify(live(app).slice(1))); }
    await app.pass();
    console.log("M1", before.length, [...new Set(steps)], live(app));
    const first = mount(React.createElement(LateReportThanks, { text: THANKS })); console.log("M1 thanks at mounting", live(first)); first.unmount();
  } finally { app.unmount(); }
});

test("M2 the practice card's Block question about a friend", async () => {
  begin("android"); const api = { block: jest.fn(), report: jest.fn() } as never; const outbox = new SafetyOutbox(api, new EventBus());
  const card = mount(React.createElement(PracticeReport, { reporting: { api, outbox, blockPeer: async () => "ok" as const, open: null, set: jest.fn() }, reported: { requestId: "r1", accountId: FRIEND, name: "quiet_owl" }, covered: () => false }));
  try { await card.pass(2000); await press(card, "Block"); console.log("M2", card.text(), card.text().includes(WARNING)); } finally { card.unmount(); }
});

test("M3 the thanks under a cover that goes: a component alone, iOS", async () => {
  begin("ios"); const said = ears(); let set!: (v: boolean) => void; const now = { covered: true };
  function Host() { const [c, change] = React.useState(true); set = change; const told = React.useMemo(() => () => now.covered, [c]); return React.createElement(CoveredContext.Provider, { value: told }, React.createElement(LateReportThanks, { text: THANKS })); }
  const app = mount(React.createElement(Host));
  try { await app.pass(); now.covered = false; set(false); await app.pass(); console.log("M3 said after the cover went", said.times(THANKS)); } finally { app.unmount(); }
});

test("M4 other notices: one line each, whatever is in them, unless asked", async () => {
  begin(); const app = mount(React.createElement(React.Fragment, null, React.createElement(Notice, { text: "a\nb", live: true }), React.createElement(Notice, { text: null, live: true }), React.createElement(Notice, { text: "c" }), React.createElement(Notice, { text: null })));
  try { const lines = app.drawn(true).filter((one) => one.type === Text).map((one) => one.words); expect(lines).toEqual(["a\nb", "", "c"]); } finally { app.unmount(); }
});

test("M5 two reports from two people, both late: each thanks is drawn and said", async () => {
  begin("ios"); const said = ears(); const q = await phoneApp(); const posts = [deferred<Response>(), deferred<Response>()]; let n = 0; q.answers.set(REPORT, () => posts[n++]!.promise);
  try {
    await q.browse();
    for (const [k, who] of ["quiet_owl", "slow_hare"].entries()) {
      await q.visit(who); await press(q.app, "Report"); await press(q.app, "Hate"); await press(q.app, "Send report"); await press(q.app, "Back");
      expect([q.app.text().includes(THANKS), said.times(THANKS)]).toEqual([false, k]);
      posts[k]!.resolve(new Response(null, { status: 204 })); await q.app.pass();
      expect([q.app.text().includes(THANKS), said.times(THANKS)]).toEqual([true, k + 1]);
    }
    await q.visit("quiet_owl"); await press(q.app, "Back"); expect([q.app.text().includes(THANKS), said.times(THANKS)]).toEqual([true, 2]);
  } finally { q.app.unmount(); }
});

test.each(["held", "failed", "answered"])("M7 a friend's profile opened again, its list %s: is the chat named in the Block question?", async (second) => {
  begin(); const q = await phoneApp(); const line: unknown[] = [second];
  try {
    q.data(LIST, { items: [request(ME, FRIEND, "accepted")] }); await q.chat(); await press(q.app, "Back"); await q.browse();
    await q.visit(); await press(q.app, "Block"); line.push("first visit", q.app.text().includes(WARNING)); await press(q.app, "Go back"); await press(q.app, "Back");
    if (second === "held") q.answers.set(LIST, () => deferred<Response>().promise);
    if (second === "failed") q.answers.set(LIST, () => Promise.reject(new Error("offline")));
    await q.visit(); line.push("hello offered", q.offered()); await press(q.app, "Block"); line.push("second visit", q.app.text().includes(WARNING), q.app.text().slice(-420));
    q.answers.set("POST /v1/blocks", () => jsonResponse({}, 201)); const yes = q.app.drawn().filter(({ type, props }) => typeof type === "string" && typeof props.onClick === "function").map((one) => one.words); line.push(yes);
    console.log("M7", JSON.stringify(line));
  } finally { q.app.unmount(); }
});

test("M6 sign-out empties the memory, also with a list and a send still out; another sign-in starts empty", async () => {
  begin(); const q = await phoneApp(); const post = deferred<Response>(), list = deferred<Response>();
  try {
    await q.browse(); q.answers.set(SEND, () => post.promise); await q.visit(); await press(q.app, OFFER); q.answers.set(LIST, () => list.promise); await q.online();
    await q.owner.auth.signOut(); post.resolve(jsonResponse(request(), 201)); list.resolve(jsonResponse({ items: [request()] })); await q.app.pass();
    await q.owner.auth.register({ handle: "nice_owl", declaredAdult: true, acceptedTerms: true } as never); await q.app.pass(); q.answers.set(LIST, () => deferred<Response>().promise);
    await q.browse(); await q.visit(); expect(action(q.app, OFFER)).toBeDefined(); expect(CARD.accountId).toBe(FRIEND); expect(ME).not.toBe(FRIEND);
  } finally { q.app.unmount(); }
});
