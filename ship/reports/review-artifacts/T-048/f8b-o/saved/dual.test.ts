// Review only (F5b, O): named orders for one thanks per receipt, the friend memory and "do that first". Prints what is seen; expectations are in q3.
import { action, begin, CARD, deferred, ears, end, field, FIRST, FRIEND, FRIENDSHIP, jsonResponse, LIST, ME, mount, OFFER, phoneApp, press, React, REPORT, request, THANKS, WARNING, type Phone } from "./o/phone";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { ProfileScreen } from "../../projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { PracticeReport } from "../../projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { Underneath } from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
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

test.each(["ios", "android"] as const)("P2 a practice card's report about the same person lies over the profile's form (%s)", async (os) => {
  begin(os); const said = heard(); const posts: ReturnType<typeof deferred<void>>[] = [];
  const api = { block: jest.fn(), report: jest.fn(() => { const d = deferred<void>(); posts.push(d); return d.promise; }), getProfile: async () => CARD, listFriendRequests: async () => ({ items: [] }) } as never;
  const outbox = new SafetyOutbox(api, new EventBus()); let up!: (v: boolean) => void;
  function Host() {
    const [card, set] = React.useState(false); up = set; const told = React.useMemo(() => () => card, [card]);
    return React.createElement(React.Fragment, null,
      React.createElement(Underneath, { panel: card, calls: null }, React.createElement(ProfileScreen, { api, profile: CARD, own: CARD, outbox, onBack: jest.fn() } as never)),
      card ? React.createElement(PracticeReport, { reporting: { api, outbox, blockPeer: async () => "ok" as const, open: null, set: jest.fn() }, reported: { requestId: "r1", accountId: FRIEND, name: "quiet_owl" }, covered: () => false } as never) : null);
  }
  const app = mount(React.createElement(Host)); const lines = () => app.text().split(THANKS).length - 1;
  try {
    await app.pass(); await press(app, "Report"); app.drawn().find((o) => typeof o.type === "string" && typeof o.props.onChangeText === "function")!.props.onChangeText!("w"); await app.pass();
    await press(app, "Harassment"); await press(app, "Send report"); posts[0]!.reject(new Error("30 s")); await app.pass();
    up(true); await app.pass(2000); await press(app, "Report"); const form = app.drawn().filter((o) => typeof o.type === "string" && typeof o.props.onChangeText === "function").map((o) => o.props["value"]);
    outbox.sent({ kind: "report", report: { targetAccountId: FRIEND, context: "profile", category: "harassment", text: "w" } } as never, true); await app.pass();
    const cardText = app.text().slice(app.text().lastIndexOf("quiet_owl"));
    expect(lines()).toBe(1);expect(said()).toBe(os==="ios"?1:0);console.log("P2", os, JSON.stringify({ form, said: said(), lines: lines(), onCard: cardText.includes(THANKS) }));
  } finally { app.unmount(); }
});

