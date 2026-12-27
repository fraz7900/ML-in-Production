// Review only (F5b, O): named orders for one thanks per receipt, the friend memory and "do that first". Prints what is seen; expectations are in q3.
import { action, begin, CARD, deferred, ears, end, field, FIRST, FRIEND, FRIENDSHIP, jsonResponse, LIST, ME, mount, OFFER, phoneApp, press, React, REPORT, request, THANKS, WARNING, type Phone } from "./o/phone";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { ProfileScreen } from "../../projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { PracticeReport } from "../../projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { CoveredContext } from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
import { SafetyOutbox, safetyOutboxFor } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";

afterEach(() => end());
const ok = () => new Response(null, { status: 204 });
const heard = () => { const e = ears(); const from = e.times(THANKS); return () => e.times(THANKS) - from; };
const drawn = (q: Phone) => q.app.text().includes(THANKS);
const tooOld = () => jsonResponse({ error: "client_too_old" }, 403);
async function cover(q: Phone) {
  const was = q.answers.get("GET /v1/friendships")!;
  q.answers.set("GET /v1/friendships", tooOld);
  await q.owner.api.listFriends().catch(() => undefined);
  await q.app.pass();
  q.answers.set("GET /v1/friendships", was);
  return action(q.app, "Not now") !== undefined;
}
async function send(q: Phone, i: number, words = "") {
  const post = deferred<Response>(); q.answers.set(REPORT, () => post.promise);
  await press(q.app, "Report message", i);
  if (words !== "") { field(q.app).onChangeText!(words); await q.app.pass(); }
  await press(q.app, "Harassment"); await press(q.app, "Send report");
  return post;
}

test.each(["ios", "android"] as const)("P1 the late answer comes to an open form that a cover lies over (%s)", async (os) => {
  begin(os); const said = heard(); const q = await phoneApp();
  try {
    await q.chat(); const post = await send(q, 0, "words"); await q.app.pass(31000);
    const covered = await cover(q); post.resolve(ok()); await q.app.pass(); const under = [drawn(q), said()];
    await press(q.app, "Not now"); const after = [drawn(q), said()];
    await press(q.app, "Back"); const left = [drawn(q), said()];
    console.log("P1", os, JSON.stringify({ covered, under, after, left }));
  } finally { q.app.unmount(); }
});

test.each(["ios", "android"] as const)("P2 a practice card's report about the same person lies over the profile's form (%s)", async (os) => {
  begin(os); const said = heard(); const posts: ReturnType<typeof deferred<void>>[] = [];
  const api = { block: jest.fn(), report: jest.fn(() => { const d = deferred<void>(); posts.push(d); return d.promise; }), getProfile: async () => CARD, listFriendRequests: async () => ({ items: [] }) } as never;
  const outbox = new SafetyOutbox(api, new EventBus()); let up!: (v: boolean) => void;
  function Host() {
    const [card, set] = React.useState(false); up = set; const told = React.useMemo(() => () => card, [card]);
    return React.createElement(React.Fragment, null,
      React.createElement(CoveredContext.Provider, { value: told }, React.createElement(ProfileScreen, { api, profile: CARD, own: CARD, outbox, onBack: jest.fn() } as never)),
      card ? React.createElement(PracticeReport, { reporting: { api, outbox, blockPeer: async () => "ok" as const, open: null, set: jest.fn() }, reported: { requestId: "r1", accountId: FRIEND, name: "quiet_owl" }, covered: () => false } as never) : null);
  }
  const app = mount(React.createElement(Host)); const lines = () => app.text().split(THANKS).length - 1;
  try {
    await app.pass(); await press(app, "Report"); app.drawn().find((o) => typeof o.type === "string" && typeof o.props.onChangeText === "function")!.props.onChangeText!("w"); await app.pass();
    await press(app, "Harassment"); await press(app, "Send report"); posts[0]!.reject(new Error("30 s")); await app.pass();
    up(true); await app.pass(2000); await press(app, "Report", 1); const form = app.drawn().filter((o) => typeof o.type === "string" && typeof o.props.onChangeText === "function").map((o) => o.props["value"]);
    outbox.sent({ kind: "report", report: { targetAccountId: FRIEND, context: "profile", category: "harassment", text: "w" } } as never, true); await app.pass();
    const cardText = app.text().slice(app.text().lastIndexOf("quiet_owl"));
    console.log("P2", os, JSON.stringify({ form, said: said(), lines: lines(), onCard: cardText.includes(THANKS) }));
  } finally { app.unmount(); }
});

test.each(["ios", "android"] as const)("P3 the late answer comes while the Block question of that form is up; then Block (%s)", async (os) => {
  begin(os); const said = heard(); const q = await phoneApp();
  try {
    await q.chat(); const post = await send(q, 0, "words"); await q.app.pass(31000); await press(q.app, "Block");
    const advice = q.app.text().includes(FIRST); post.resolve(ok()); await q.app.pass(); const during = [drawn(q), said(), q.app.text().includes(FIRST)];
    q.answers.set("POST /v1/blocks", ok); q.data("GET /v1/friendships", { items: [] }); await press(q.app, "Block"); await q.app.pass(1000);
    console.log("P3", os, JSON.stringify({ advice, during, afterBlock: [drawn(q), said()], text: q.app.text().slice(0, 120) }));
  } finally { q.app.unmount(); }
});

test("P4 two receipts come while a third form is open", async () => {
  begin("ios"); const said = heard(); const q = await phoneApp();
  try {
    await q.chat(); const a = await send(q, 0); await press(q.app, "Back"); await q.app.pass(31000);
    const b = await send(q, 1); await press(q.app, "Back"); await press(q.app, "Report message", 2);
    a.resolve(ok()); await q.app.pass(); b.resolve(ok()); await q.app.pass(); const beside = [drawn(q), said()];
    await press(q.app, "Back"); console.log("P4", JSON.stringify({ beside, after: [drawn(q), said()] }));
  } finally { q.app.unmount(); }
});

test("P5 a thanks waits under a cover, and beneath the chat closes because the person is gone", async () => {
  begin("ios"); const said = heard(); const q = await phoneApp();
  try {
    await q.chat(); const post = await send(q, 0); await press(q.app, "Back"); const covered = await cover(q);
    post.resolve(ok()); await q.app.pass(); q.data("GET /v1/friendships", { items: [] }); q.answers.set(`GET /v1/friendships/${FRIENDSHIP}/messages`, () => jsonResponse({ error: "not_found" }, 404));
    await q.online(); await q.app.pass(1000); if (action(q.app, "Not now")) await press(q.app, "Not now"); await q.app.pass();
    console.log("P5", JSON.stringify({ covered, after: [drawn(q), said()], text: q.app.text().slice(0, 160) }));
  } finally { q.app.unmount(); }
});

test("P6 friend memory: suspension lifted, slow list; then a new sign-in; a full list without the friendship", async () => {
  begin("android"); const q = await phoneApp(); const out: Record<string, unknown> = {};
  const ask = async () => { await press(q.app, "Block"); const a = [q.app.text().includes(WARNING), q.offered()]; await press(q.app, "Go back"); return a; };
  try {
    q.data(LIST, { items: [request(FRIEND, ME, "accepted")] }); await q.browse(); await q.visit(); out.first = await ask();
    await q.suspend(); await q.lift(); q.answers.set(LIST, () => deferred<Response>().promise); await q.browse(); await q.visit(); out.lifted = await ask();
    await q.owner.auth.signOut(); await q.app.pass(); await q.owner.auth.register({ handle: "nice_owl", declaredAdult: true, acceptedTerms: true } as never); await q.app.pass();
    await q.browse(); await q.visit(); out.newSignIn = [q.offered(), q.app.text().includes("already connected")]; await press(q.app, "Block"); out.newWarning = q.app.text().includes(WARNING); await press(q.app, "Go back");
    q.data(LIST, { items: [request(FRIEND, ME, "accepted")] }); await q.online(); out.again = await ask();
    q.data(LIST, { items: [] }); await q.online(); out.ended = [await ask(), q.app.text().includes("already connected"), q.offered()];
    console.log("P6", JSON.stringify(out));
  } finally { q.app.unmount(); }
});

test("P7 their request, then accepted, then the friendship ends, in one open profile and at the next visit", async () => {
  begin("android"); const q = await phoneApp(); const out: unknown[] = []; const look = () => out.push([q.offered(), /already connected|already asked|You've sent/.exec(q.app.text())?.[0] ?? "-"]);
  try {
    q.data(LIST, { items: [request(FRIEND, ME)] }); await q.browse(); await q.visit(); look();
    q.data(LIST, { items: [request(FRIEND, ME, "accepted")] }); await q.online(); look();
    q.data(LIST, { items: [] }); await q.online(); look(); await press(q.app, "Back"); await q.visit(); look();
    console.log("P7", JSON.stringify(out));
  } finally { q.app.unmount(); }
});

test("P8 the advice by message: the notice box's Try again, 30 s and a late answer, a general form, a second failure after a success", async () => {
  begin("android"); const q = await phoneApp(); const out: Record<string, unknown> = {};
  const advice = async () => { await press(q.app, "Block"); const a = [q.app.text().includes(WARNING), q.app.text().includes(FIRST)]; await press(q.app, "Go back"); return a; };
  try {
    await q.chat(); const post = await send(q, 0); out.flying = await advice(); await q.app.pass(31000); out.after30 = await advice();
    await press(q.app, "Back"); await press(q.app, "Report message", 1); out.other = await advice(); await press(q.app, "Back"); await press(q.app, "Report message", 0);
    const again = deferred<Response>(); q.answers.set(REPORT, () => again.promise); await press(q.app, "Try again"); out.retry = await advice();
    again.resolve(jsonResponse({ error: "internal" }, 500)); await q.app.pass(); out.retryFailed = await advice();
    post.resolve(ok()); await q.app.pass(); out.late = await advice(); await press(q.app, "Back"); out.general = await advice();
    q.answers.set(REPORT, () => jsonResponse({ error: "internal" }, 500)); await press(q.app, "Report message", 0); await press(q.app, "Hate"); await press(q.app, "Send report"); out.failedAgain = await advice();
    await press(q.app, "Back"); await press(q.app, "Report message", 2); out.third = await advice(); await press(q.app, "Back");
    await q.suspend(); await q.lift(); await q.tile(CARD.handle); await press(q.app, "Report message", 0); out.lifted = await advice();
    console.log("P8", JSON.stringify(out));
  } finally { q.app.unmount(); }
});

test("P9 a Block that comes out of sight: how often the chat is left and the friends are read", async () => {
  begin("android"); const q = await phoneApp();
  try {
    await q.chat(); const post = deferred<Response>(); q.answers.set("POST /v1/blocks", () => post.promise); await press(q.app, "Block"); await press(q.app, "Block"); await q.app.pass(31000);
    const failed = q.app.text().includes("blocked") || q.app.text().includes("Try again"); const before = q.sent.filter((s) => s === "GET /v1/friendships").length;
    q.data("GET /v1/friendships", { items: [] }); post.resolve(ok()); await q.app.pass(1000);
    console.log("P9", JSON.stringify({ failed, reads: q.sent.filter((s) => s === "GET /v1/friendships").length - before, text: q.app.text().slice(0, 140) }));
  } finally { q.app.unmount(); }
});

test("P10 sign-out with a report still out: nothing is thanked in the next sign-in, and nothing is known of its message", async () => {
  begin("ios"); const said = heard(); const q = await phoneApp();
  try {
    await q.chat(); const post = await send(q, 0); const box = safetyOutboxFor(q.owner.scopes.current()!)!; const during = box.messageReported?.("msg_m1".padEnd(26,"X"));
    await q.owner.auth.signOut(); await q.app.pass(1000); const out = [drawn(q), said()]; post.resolve(ok()); await q.app.pass(); await q.owner.auth.register({ handle: "nice_owl", declaredAdult: true, acceptedTerms: true } as never); await q.app.pass(1000);
    console.log("P10", JSON.stringify({ out, during, old: box.messageReported?.("msg_m1".padEnd(26,"X")), fresh: safetyOutboxFor(q.owner.scopes.current()!)!.messageReported?.("msg_m1".padEnd(26,"X")), after: [drawn(q), said()] }));
  } finally { q.app.unmount(); }
});
void SafetyPanel; void OFFER;
