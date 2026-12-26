// Review only, 507 and 506: the deletion unknown and the key dead, in every state; what goes out by itself, what each tap does.
import { app, fakes, unfake, no, jsonResponse, reach, sessionOf, DEL, Socket, back } from "./app";
import { mount } from "./mount";

beforeEach(() => fakes("android"));
afterEach(() => { jest.useRealTimers(); unfake(); });
const settle = async () => { for (let n = 0; n < 5; n += 1) await new Promise((r) => setImmediate(r)); };
const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };
const A = sessionOf("A").sessionToken;
const STATES = ["active", "suspended", "too old", "offline"] as const;
const WAYS = ["Not now", "Android back", "Delete: 200", "Delete: 401", "Delete: no answer, then Not now"] as const;

test.each(STATES)("%s: quiet for a day, and every way out", async (state) => {
  const report: string[] = [];
  for (const way of WAYS) {
    Socket.all = [];
    const a = await app();
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
    const s = mount(a.element);
    await step(50);
    const go = async (label: string) => { s.tap(label); await step(20); await step(600); };
    // The connection has been refused three times, so that the rule is at work when it begins.
    for (let n = 0; n < 3; n += 1) { Socket.all.at(-1)!.onclose?.(); await step(6_000); }
    if (state === "suspended") { a.server.barred = { status: "suspended", reason: "rules", until: null }; a.auth.suspended(A); await step(100); }
    else await go("Settings");
    await go("Delete my account");
    // The request gets no useful answer; meanwhile our 401 is heard.
    const slow = (made: () => Response) => () => new Promise<Response>((done) => setTimeout(() => done(made()), 1_000));
    const bad = state === "too old" ? () => no(403, "client_too_old") : () => no(503, "internal");
    a.answers.set(DEL, slow(bad));
    s.tap("Delete for good"); await step(100);
    if (a.count(DEL) === 0) console.log("no DELETE went out", performance.now(), JSON.stringify(a.auth.getView().deletion), JSON.stringify(reach(s, "android").buttons));
    const beneathSending = s.hosts().map((one) => s.words(one)).filter((words) => words.trim() === "Delete my account").length;
    a.server.dead.add(A);
    if (state === "suspended") void a.auth.checkAccount(); else await a.owner.scopes.current()!.api.listFriends().catch(() => null);
    await step(5_000);
    const view = a.auth.getView();
    if (view.deletion !== "unknown") console.log(JSON.stringify([way, view.state.kind, a.sent.slice(-8).map(({ line }) => line), s.text().slice(0, 200)]));
    expect([view.deletion, a.owner.scopes.current() === null || state === "suspended", view.barred !== null]).toEqual(["unknown", true, state === "suspended"]);
    if (state === "offline") a.answers.set(DEL, () => Promise.reject(new Error("offline")));
    // A day with returns, late 401s, a foreign 401, old sockets that open and close, and the clock past every renewal.
    const from = a.sent.length;
    const old = Socket.all.slice();
    for (let n = 0; n < 24; n += 1) {
      for (const [spy] of (require("react-native").AppState.addEventListener as jest.Mock).mock.calls.map((call: unknown[]) => [call[1]])) if (n % 6 === 0) (spy as (x: string) => void)("active");
      void a.front();
      void a.auth.sessionRejected(A); a.auth.checkSignIn(A); a.auth.connectionRefused(A); a.auth.connectionAccepted(); a.auth.onForeground();
      old.forEach((one) => { one.onopen?.(); one.onclose?.(); });
      await step(60 * 60_000);
    }
    // The public catalogue goes without a key: that is the check whether this app is still too old, on a return.
    const quiet = a.sent.slice(from).filter(({ line, token }) => token !== null || line !== "GET /v1/catalog").map(({ line }) => line);
    const seen = reach(s, "android").buttons;
    const beneath = s.hosts().filter((one) => typeof (one.props.onClick ?? one.props.onPress) === "function" && s.words(one).trim() === "Delete my account").length;
    const at = a.sent.length;
    if (way === "Not now") await go("Not now");
    if (way === "Android back") { back.at(-1)!(); await step(600); }
    if (way === "Delete: 200") { a.answers.set(DEL, () => jsonResponse({ eraseBy: "2027-01-24T10:00:00.000Z" })); await go("Delete for good"); }
    if (way === "Delete: 401") { a.answers.set(DEL, () => no(401, "unauthorized")); await go("Delete for good"); }
    if (way.startsWith("Delete: no")) { await go("Delete for good"); await step(12_000); expect(a.auth.getView().deletion).toBe("unknown"); await go("Not now"); }
    await step(1_000);
    report.push(`${way}: by itself in a day ${JSON.stringify(quiet)}, new sockets ${Socket.all.length - old.length}, buttons ${JSON.stringify(seen)}, beneath while sending ${beneathSending}, after ${beneath}; the tap sent ${JSON.stringify(a.sent.slice(at).map(({ line }) => line))}; then ${a.auth.getView().state.kind}: ${s.text().slice(0, 90)}`);
    expect([quiet, beneath, s.errors, a.auth.getView().state.kind]).toEqual([[], 0, [], "signedOut"]);
    s.render(null);
    jest.useRealTimers();
  }
  console.log(`${state}\n${report.join("\n")}`);
}, 120_000);
