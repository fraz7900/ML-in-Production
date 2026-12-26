// Review only, question 4: once a sign-in is over, nothing of it goes out and nothing old comes in; and the small state.
// Every answer can be held; at the end all are let go, old frames and closings arrive, and an hour passes.
import * as React from "react";

import { app, fakes, unfake, no, jsonResponse, reach, sessionOf, FRIEND, DEL, KEY, Socket, type Screen } from "./app";
import { mount } from "./mount";
import { FRIENDSHIP, ME, makeMessage, makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";

jest.mock("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/rollout", () => ({ ...(jest.requireActual("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/rollout") as object), PRACTICE_SCREENS_ENABLED: true }));

beforeEach(() => fakes());
afterEach(() => { jest.useRealTimers(); unfake(); });
const settle = async () => { for (let n = 0; n < 5; n += 1) await new Promise((r) => setImmediate(r)); };
const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };
const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
const A = sessionOf("A").sessionToken;
const B = sessionOf("B").sessionToken;

async function begin() {
  const a = await app();
  a.good("GET /v1/friend-requests", { items: [makeRequest()] });
  a.good("GET /v1/me/practice", { state: "ready", requestsOn: true });
  a.good(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  const held: (() => void)[] = [];
  const hold = { on: false };
  const get = a.answers.get.bind(a.answers);
  a.answers.get = ((line: string) => {
    const made = get(line) ?? (() => jsonResponse({ items: [] }));
    if (!hold.on || line === DEL || line === "DELETE /v1/session") return made;
    return () => new Promise<Response>((done) => held.push(() => done(made() as Response)));
  }) as never;
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  const s = mount(a.element);
  await step(50);
  const go = async (label: string) => { if (s.button(label) !== undefined) { s.tap(label); await step(20); } };
  return { a, s, held, hold, go };
}
const frames = (n: number) => [
  { v: 1, eventId: `evt_${String(n).padStart(22, "x")}`, type: "chat.message", message: makeMessage("late", "2026-12-24T00:00:01.000Z", FRIEND) },
  { v: 1, eventId: `evt_${String(n + 50).padStart(22, "x")}`, type: "friend.request.received", request: makeRequest() },
  { v: 1, eventId: `evt_${String(n + 90).padStart(22, "x")}`, type: "block.applied", accountId: FRIEND },
];
const ENDS = ["signs out", "401", "deletes", "suspended", "suspended, then signs out"] as const;

test.each(ENDS)("%s: 14 random orders", async (end) => {
  const loud: string[] = []; const closedTwice: number[] = [];
  for (let seed = 1; seed <= Number(process.env.SEEDS ?? 14); seed += 1) {
    Socket.all = [];
    const roll = dice(seed * 4409 + end.length);
    const t = await begin();
    const { a, s, held, hold, go } = t;
    if (roll() < 0.7) { const socket = Socket.all.at(-1)!; socket.open = true; socket.onopen?.(); await step(20); }
    else {
      // A real connection closes once. TWICE keeps the older probe's way: it closes the last one every 4.5 s, although a wait may now be 9 s.
      const closed = new Set<Socket>(); let twice = 0;
      for (let n = 0; n < 3; n += 1) { const last = Socket.all.at(-1)!; if (closed.has(last)) twice += 1; closed.add(last); last.onclose?.(); await step(process.env.TWICE ? 4_500 : 9_100); }
      if (twice > 0) closedTwice.push(seed);
    }
    await go(["calm_fox", "Requests", "Settings", "Find friends"][Math.floor(roll() * 4)]!);
    hold.on = true;
    // Things under way when it ends.
    if (roll() < 0.6) { s.hosts().filter((h) => typeof h.props.onChangeText === "function").forEach((h) => h.props.onChangeText("words")); await step(5); await go("Send"); await go("Accept"); }
    if (roll() < 0.6) void a.front(); // its own turns wait for the faked timers
    void a.owner.scopes.current()?.api.listFriends().catch(() => null);
    await step(Math.floor(roll() * 3_000));
    const old = Socket.all.slice();
    // Each socket made from here on: when, in which state, called from where.
    const endedAt = Date.now(); let phase = 'end';
    const push = Socket.all.push.bind(Socket.all);
    Socket.all.push = ((one: Socket) => { if (one.token === A) loud.push(`seed ${seed}: socket ${Date.now() - endedAt} ms after, ${phase}, ${a.auth.getView().state.kind}, scope ${a.owner.scopes.current() === null ? 'none' : 'live'}, ${(new Error().stack ?? '').split('\n').filter((l) => /apps.mobile.(src|App)/.test(l)).slice(0, 4).map((l) => l.replace(/.*apps.mobile./, '').replace(')', '')).join(' < ')}`); return push(one); }) as never;
    if (end === "signs out") void a.auth.signOut();
    else if (end === "deletes") void a.auth.deleteAccount();
    else if (end === "401") { a.server.dead.add(A); void a.auth.sessionRejected(A); }
    else { a.server.barred = { status: "suspended", reason: "rules", until: null }; a.auth.suspended(A); if (end.endsWith("signs out")) { await step(roll() * 500); void a.auth.signOut(); } }
    // React puts its effects away in real time, the faked clock would run 200 ms ahead of it: BREATH lets it go first.
    if (process.env.BREATH) await settle();
    const sockets = Socket.all.length;
    phase = '200'; await step(200); phase = 'later';
    if (Socket.all.length > sockets && process.env.BREATH) loud.push(`seed ${seed}: made after React had put its effects away`);
    const over = end !== "suspended";
    if (over && a.auth.getView().state.kind !== "signedOut") loud.push(`seed ${seed}: ${a.auth.getView().state.kind}`);
    if (over && a.disk.data.has(KEY)) loud.push(`seed ${seed}: the key is still stored`);
    const another = over && roll() < 0.5;
    if (another) { hold.on = false; a.answers.set("GET /v1/friendships", () => jsonResponse({ items: [] })); void a.auth.register({ handle: "fresh_one", declaredAdult: true, acceptedTerms: true } as never); await step(500); if (a.auth.token() !== B) loud.push(`seed ${seed}: no new account`); }
    const from = a.sent.length; const view = JSON.stringify(a.auth.getView());
    held.splice(0).sort(() => roll() - 0.5).forEach((go_) => go_());
    await step(30);
    old.forEach((socket, n) => frames(n).forEach((frame) => socket.onmessage?.({ data: JSON.stringify(frame) })));
    old.forEach((socket) => { socket.onopen?.(); socket.onclose?.(); });
    await step(30);
    for (let n = 0; n < 12; n += 1) { await step(5 * 60_000); held.splice(0).forEach((go_) => go_()); }
    const mine = a.sent.slice(from).filter(({ token }) => token === A).map(({ line }) => line).filter((line) => !(end === "suspended" && ["GET /v1/account/status", "POST /v1/session/renew"].includes(line)));
    if (mine.length > 0) loud.push(`seed ${seed}: ${mine.join(", ")}`);
    if (/hello late|calm_fox/.test(s.text())) loud.push(`seed ${seed}: old words: ${s.text().slice(0, 120)}`);
    if (over && !another && JSON.stringify(a.auth.getView()) !== view) loud.push(`seed ${seed}: the view changed: ${view} -> ${JSON.stringify(a.auth.getView())}`);
    if (Socket.all.filter((one) => one.token === A).length > old.length) loud.push(`seed ${seed}: a new socket with the old key, left open ${Socket.all.filter((one) => one.token === A && !one.closed && !old.includes(one)).length}`);
    if (s.errors.length > 0) loud.push(`seed ${seed}: threw ${String(s.errors[0])}`);
    s.render(null);
    jest.useRealTimers();
  }
  console.log(end, JSON.stringify(loud, null, 1), `closed twice by the probe: ${closedTwice.join(" ")}; sockets with the old key in: ${[...new Set(loud.filter((l) => l.includes("a new socket")).map((l) => /seed (\d+)/.exec(l)![1]))].join(" ")}`);
  expect(loud).toEqual([]);
}, 120_000);

test("the small state: an hour of it, what goes out, what is there to press, and the ways out", async () => {
  const report: string[] = [];
  for (const watched of [false, true]) for (const out of ["Not now", "Delete for good", "back at the end"]) {
    Socket.all = [];
    const { a, s, go } = await begin();
    if (watched) for (let n = 0; n < 3; n += 1) { Socket.all.at(-1)!.onclose?.(); await step(4_500); }
    else { const socket = Socket.all.at(-1)!; socket.open = true; socket.onopen?.(); await step(20); }
    a.answers.set(DEL, () => no(503, "internal"));
    await go("Settings"); await go("Delete my account"); await step(600);
    a.answers.set(DEL, () => new Promise((done) => setTimeout(() => done(no(503, "internal")), 1_000)));
    s.tap("Delete for good"); await step(100);
    const during = reach(s).buttons;
    a.server.dead.add(A);
    await a.owner.scopes.current()!.api.listFriends().catch(() => null); await step(20);
    const sending = `${s.text().slice(0, 60)} ${JSON.stringify(reach(s).buttons)}`;
    await step(5_000);
    const from = a.sent.length;
    const view = a.auth.getView();
    for (let n = 0; n < 12; n += 1) await step(5 * 60_000);
    const lines = a.sent.slice(from).map(({ line }) => line);
    const count = JSON.stringify([...new Set(lines)].map((line) => [line, lines.filter((one) => one === line).length]));
    report.push(`watched ${watched}, ${out}: scope ${a.owner.scopes.current() === null ? "none" : "live"}, deletion ${view.deletion}, before ${JSON.stringify(during)}, sending: ${sending}\n   an hour: ${count}, sockets ${Socket.all.filter((one) => !one.closed).length} not closed by the app, buttons ${JSON.stringify(reach(s).buttons)}`);
    if (out === "Delete for good") a.answers.set(DEL, () => no(401, "unauthorized"));
    if (out === "back at the end") { a.server.deleted.add(A); a.answers.set(DEL, () => jsonResponse({ eraseBy: "2027-01-24T10:00:00.000Z" })); await go("Delete for good"); } else await go(out);
    await step(3_000);
    report.push(`   then: ${a.auth.getView().state.kind}: ${s.text().slice(0, 170)}`);
    expect(s.errors).toEqual([]);
    expect(a.auth.getView().state.kind).toBe("signedOut");
    s.render(null);
    jest.useRealTimers();
  }
  console.log(report.join("\n"));
}, 120_000);
