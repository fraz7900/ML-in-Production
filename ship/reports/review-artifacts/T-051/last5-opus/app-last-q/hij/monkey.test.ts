// Review only, 286 and question 1: the whole app, practice switched on, with the real React. Random taps, words, server
// answers, calls, covers, suspensions and deletions; after every step nothing may have thrown and something is drawn.
// STRICT=1 draws in React's strict mode (every effect runs twice). NODE_ENV=production takes the production build.
import * as React from "react";

import { app, fakes, unfake, turn, no, jsonResponse, reach, press, toDelete, FRIEND, DEL, Socket, type App, type Screen } from "./app";
import { mount } from "./mount";
import { FRIENDSHIP, ME, makeMessage, makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";

jest.mock("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/rollout", () => ({ ...(jest.requireActual("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/rollout") as object), PRACTICE_SCREENS_ENABLED: true }));

const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
const strict = process.env.STRICT === "1";
const complaints: string[] = [];
beforeEach(() => {
  fakes();
  complaints.length = 0;
  jest.spyOn(console, "error").mockImplementation((...words: unknown[]) => void complaints.push(words.map(String).join(" ").slice(0, 300)));
});
afterEach(() => unfake());

const talk = (status = "pending") => ({ kind: "practice", language: "en", promptId: "practice_short", id: `treq_${"T".repeat(22)}`, requester: FRIEND, recipient: ME, status, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString() });
async function world() {
  const a = await app();
  const get = a.answers.get.bind(a.answers);
  const wild = { fail: 0, roll: () => 1, card: true, talk: false, sentWith: new Set<string>() };
  a.answers.get = ((line: string) => {
    if (wild.roll() < wild.fail && line !== DEL) {
      const [status, word] = [[500, "internal"], [503, "internal"], [429, "rate_limited"], [404, "not_found"], [409, "conflict"], [403, "client_too_old"]][Math.floor(wild.roll() * 6)] as [number, string];
      return () => no(status, word);
    }
    if (line.startsWith("GET /v1/discovery")) return () => jsonResponse({ items: wild.card ? [CARD] : [], nextCursor: null });
    return get(line);
  }) as never;
  a.good("GET /v1/me/practice", { state: "ready", requestsOn: true });
  a.good("GET /v1/friend-requests", { items: [makeRequest()] });
  a.good(`GET /v1/profiles/${FRIEND}`, CARD);
  a.good(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  a.answers.set("GET /v1/talk-requests", () => jsonResponse({ items: wild.talk ? [talk()] : [] }));
  a.answers.set("POST /v1/reports", () => new Response(null, { status: 204 }));
  a.answers.set("POST /v1/blocks", () => new Response(null, { status: 204 }));
  const element = strict ? React.createElement(React.StrictMode, null, a.element) : a.element;
  const start = async () => { const s = mount(element); await turn(); await turn(); return s; };
  return { a, wild, start };
}
const calm = (s: Screen, why: string) => {
  if (s.errors.length > 0 || s.text() === "" && s.hosts().length < 2) throw new Error(`${why}: ${s.errors.map(String).join(" | ")} drawn: ${s.text().slice(0, 100)}`);
};
const bad = () => complaints.filter((line) => /must not return|Maximum update|unmounted|not a function|Cannot read|same key|flushSync|Invalid hook/.test(line));

test(`which React: ${process.env.NODE_ENV}`, () => {
  expect((React as { act?: unknown }).act === undefined).toBe(process.env.NODE_ENV === "production");
});

test("every screen by hand: tabs, chat with reports, profile with the practice part, requests, settings, card, covers, small screen", async () => {
  const { a, wild, start } = await world();
  const s = await start();
  const seen: string[] = [];
  const at = (words: string) => { calm(s, words); seen.push(words); expect(s.text()).toContain(words); };
  await a.online();
  await press(s, "calm_fox"); at("hello abc");
  await press(s, "Report"); at("What is the problem?");
  await press(s, "Report"); await press(s, "Report message"); calm(s, "report message");
  await press(s, "Back");
  await press(s, "Find friends"); await press(s, "music"); await press(s, "Browse"); at("calm_fox");
  const card = s.hosts().find((host) => typeof host.props.onClick === "function" && s.words(host).startsWith("calm_fox"))!;
  card.props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} }); await turn(); await turn();
  at("Practice call"); await press(s, "Report"); at("What is the problem?"); await press(s, "Back");
  await press(s, "Requests"); calm(s, "requests");
  await press(s, "Settings"); at("Delete my account");
  wild.talk = true; Socket.all.at(-1)!.onclose?.(); await turn(); a.owner.scopes.current()!; await a.front(); await turn();
  calm(s, "a request's card");
  seen.push(`card drawn: ${s.text().includes("Do you have a few minutes")}`);
  wild.talk = false; await a.front();
  a.answers.set("GET /v1/friendships", () => no(403, "client_too_old")); await a.front(); await turn(); calm(s, "update");
  seen.push(`update: ${/update/i.test(s.text())}`);
  s.render(null); calm({ ...s, text: () => "gone" } as Screen, "taken away");
  const again = await start(); calm(again, "drawn again");
  a.server.barred = { status: "suspended", reason: "spam", until: null }; await a.auth.checkAccount(); await turn();
  calm(again, "suspended"); expect(again.text()).toContain("suspended");
  await press(again, "Sign out"); calm(again, "sign out?"); await press(again, "Cancel");
  await press(again, "Delete my account"); calm(again, "delete, barred");
  again.render(null);
  expect(again.errors).toEqual([]);
  console.log(seen.join("; "));
  expect(bad()).toEqual([]);
});

test("the small screen without a scope: drawn, deleted under it, left by Not now", async () => {
  const { a, start } = await world();
  const s = await start(); await a.online();
  await toDelete(s);
  let fail!: () => void;
  a.answers.set(DEL, () => new Promise((done) => { fail = () => done(no(503, "internal")); }));
  await press(s, "Delete for good");
  a.server.dead.add(a.auth.token()!);
  await a.owner.scopes.current()!.api.listFriends().catch(() => null); await turn(); // a held 401
  calm(s, "held"); expect(a.owner.scopes.current()).toBeNull();
  fail(); await turn(); await turn(); fail(); await turn(); await turn();
  calm(s, "unknown");
  console.log("unknown and dead:", JSON.stringify(reach(s).buttons), s.text());
  await press(s, "Not now"); await turn();
  calm(s, "after not now");
  expect(a.auth.getView().state.kind).toBe("signedOut");
  expect(s.text()).toContain("Welcome to Yaarian");
  s.render(null);
  expect(bad()).toEqual([]);
});

const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
const SEEDS = Number(process.env.SEEDS ?? 40);
test(`${SEEDS} random walks of 60 steps`, async () => {
  const reached = new Map<string, number>();
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const roll = dice(seed * 6151 + 7);
    const { a, wild, start } = await world();
    let s = await start();
    let ringing: { id: string } | null = null;
    const steps: string[] = [];
    wild.roll = roll;
    const quiet = async () => { for (let n = 0; n < 2; n += 1) await turn(); };
    for (let step = 0; step < 60; step += 1) {
      const dices = roll();
      const choices = [...reach(s).buttons.filter((one) => !one.endsWith("(off)")), ...s.hosts().filter((h) => typeof h.props.onClick === "function").map((h) => s.words(h).trim())];
      let done = "";
      if (dices < 0.62 && choices.length > 0) {
        const label = choices[Math.floor(roll() * choices.length)]!;
        done = `tap ${label}`;
        if (/^(Delete for good|Yes, sign out|Sign out for good)$/.test(label) && roll() < 0.6) done = "not taken";
        else if (s.button(label) !== undefined) { s.tap(label); }
      } else if (dices < 0.66) {
        done = "type"; const fields = s.hosts().filter((h) => typeof h.props.onChangeText === "function");
        if (fields.length > 0) fields[Math.floor(roll() * fields.length)]!.props.onChangeText("some words");
      } else if (dices < 0.72) { done = "front"; void a.front(); }
      else if (dices < 0.77) { done = "socket opens"; const last = Socket.all.at(-1); if (last && !last.closed && !last.open) { last.open = true; last.onopen?.(); } }
      else if (dices < 0.81) { done = "socket closes"; const last = Socket.all.at(-1); if (last && !last.closed) { last.open = false; last.onclose?.(); } }
      else if (dices < 0.84 && a.owner.scopes.current() !== null && ringing === null) { done = "ring"; ringing = await a.ring().catch(() => null); }
      else if (dices < 0.87 && ringing !== null && a.owner.scopes.current() !== null) { done = "gives up"; const live = ringing; ringing = null; await a.giveUp(live).catch(() => undefined); }
      else if (dices < 0.89) { done = "barred"; a.server.barred = a.server.barred === null ? { status: "suspended", reason: "spam", until: null } : null; void a.auth.checkAccount(); }
      else if (dices < 0.92) { done = "friend gone"; a.good("GET /v1/friendships", { items: [] }); a.answers.set(`GET /v1/friendships/${FRIENDSHIP}/messages`, () => no(404, "not_found")); wild.card = false; }
      else if (dices < 0.95) { done = "failures"; wild.fail = wild.fail === 0 ? 0.3 : 0; }
      else if (dices < 0.97) { done = "talk"; wild.talk = !wild.talk; void a.front(); }
      else if (dices < 0.98) { done = "key dead"; const token = a.auth.token(); if (token !== null) a.server.dead.add(token); }
      else { done = "drawn anew"; s.render(null); s = await start(); }
      steps.push(done);
      await quiet();
      calm(s, `seed ${seed}, ${steps.slice(-8).join(" > ")}`);
      const title = s.text().slice(0, 22); reached.set(title, (reached.get(title) ?? 0) + 1);
    }
    s.render(null);
    if (s.errors.length > 0) throw new Error(`seed ${seed} at the end: ${s.errors.map(String).join()}`);
    if (bad().length > 0) throw new Error(`seed ${seed}: ${bad()[0]} after ${steps.slice(-8).join(" > ")}`);
  }
  console.log([...reached].sort((x, y) => y[1] - x[1]).map(([title, n]) => `${n} ${title}`).join("\n"), "\ncomplaints:", [...new Set(complaints)].slice(0, 5));
}, 110_000);
