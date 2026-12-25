// Review only, T-052 E9c: three follow-ups of again.probe.test.ts.
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { DEL, KEY, Socket, app, deferred, fakes, no, pass, press, reach, said, toDelete, turn, unfake, type App, type Screen } from "./app";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
beforeEach(() => fakes());
afterEach(unfake);

const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const GO = words.DELETE_FOR_GOOD;
const bar = { status: "suspended", until: null, reason: "spam" };
const FIRST = words.DELETE_SENTENCES[0]!;
const look = (t: App, screen: Screen) => ({ del: screen.text().includes(words.DELETE_TITLE), call: screen.text().includes("is calling you"), state: t.auth.getView().state.kind, deletion: t.auth.getView().deletion, key: t.disk.data.has(KEY), buttons: reach(screen).buttons });

it("a ringing call on top after the failure; the closing socket's question gets 401, the second request 503: is the call still on top?", async () => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); screen.tap(GO); await turn(); await t.ring();
  wait.resolve(no(503, "unavailable")); await turn(); await turn(); const top = look(t, screen);
  t.answers.set(DEL, () => no(503, "unavailable")); t.server.dead.add(t.auth.token()!);
  await t.auth.checkAccount(); await turn(); await turn();
  const after = look(t, screen); note("call, status 401, second 503", { top, after, sent: t.count(DEL) });
  expect([top.call, top.del, after.call, after.del]).toEqual([true, false, true, false]);
});

it("our 401 is known, the second request got 503, then `Not now`: does the app go on as if signed in?", async () => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  t.answers.set(DEL, () => { t.server.dead.add(t.auth.token()!); return no(503, "unavailable"); });
  await press(screen, GO); const last = Socket.all.at(-1)!; last.open = false; last.onclose?.(); await turn(); await turn();
  const failed = look(t, screen); const at = t.sent.length;
  await press(screen, words.NOT_NOW_INSTEAD); const now = look(t, screen); await pass(3000); const later = look(t, screen); const alone = t.lines(at);
  await press(screen, "Requests"); await turn(); const asked = { ...look(t, screen), ended: screen.text().includes(account.SESSION_ENDED_TEXT) };
  note("not now after a known 401", { failed, now, later, alone, asked, sent: t.count(DEL) });
  expect(later.state).toBe("signedOut");
});

it.each(["comes", "is lifted"])("iOS, a suspension %s while the request is out: how often is the first sentence said?", async (way) => {
  const t = await app(); if (way === "is lifted") t.server.barred = bar;
  const screen = await t.start(); await turn(); const from = said.length; await toDelete(screen, way === "is lifted");
  const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); screen.tap(GO); await turn();
  if (way === "comes") { t.server.barred = bar; t.auth.suspended(t.auth.token()!); } else { t.server.barred = null; void t.auth.checkAccount(); }
  await turn(); await turn(); const often = said.slice(from).filter((one) => one.startsWith(FIRST)).length;
  note(`said, ${way}`, often); expect(often).toBe(1);
});
