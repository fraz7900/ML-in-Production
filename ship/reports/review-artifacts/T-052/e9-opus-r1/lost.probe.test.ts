// Review only, T-052 E9a: a deletion that HAPPENED and whose 200 is lost. What does the person learn, and is the second try reachable?
import { SESSION_ENDED_TEXT } from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { DEL, ERASE_BY, KEY, app, fakes, jsonResponse, ok, pass, press, said, toDelete, turn, unfake } from "./app";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
beforeEach(() => fakes());
afterEach(unfake);

const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const kind = (text: string) => ({ unknown: text.includes(words.DELETE_UNKNOWN_TEXT), ended: text.includes(SESSION_ENDED_TEXT), deleted: text.includes(words.deletedText(ERASE_BY)) });

it("CONTROL the 200 arrives, the socket closes and other requests get 401 first: the good news, nothing sent after it", async () => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  const from = t.sent.length;
  await press(screen, words.DELETE_FOR_GOOD); await pass(50);
  note("control", { kind: kind(screen.text()), sent: t.lines(from), key: t.disk.data.has(KEY), said: said.slice(-2) });
  expect(kind(screen.text())).toEqual({ unknown: false, ended: false, deleted: true });
  const after = t.lines(from).slice(t.lines(from).indexOf(DEL) + 1);
  expect(after.filter((line) => line !== "GET /v1/account/status")).toEqual([]);
});

it.each(["socket open", "no socket"])("PROBE a deletion that happened, its answer lost on the way (%s): `We don't know`, and a second try tells the date", async (net) => {
  const t = await app(); const screen = await t.start(); if (net === "socket open") await t.online(); await toDelete(screen);
  const good = t.answers.get(DEL)!;
  t.answers.set(DEL, async () => { await good(); await pass(30); throw new Error("connection lost"); });
  await press(screen, words.DELETE_FOR_GOOD); await pass(80);
  const seen = kind(screen.text());
  note(net, { seen, key: t.disk.data.has(KEY), sent: t.lines(-6) });
  expect(seen).toEqual({ unknown: true, ended: false, deleted: false });
  t.answers.set(DEL, ok);
  await press(screen, words.DELETE_FOR_GOOD); await turn();
  expect(kind(screen.text()).deleted).toBe(true);
});

it("PROBE lost answer without a socket, then the app comes to the front before the second try", async () => {
  const t = await app(); const screen = await t.start(); await toDelete(screen);
  const good = t.answers.get(DEL)!;
  t.answers.set(DEL, async () => { await good(); throw new Error("connection lost"); });
  await press(screen, words.DELETE_FOR_GOOD); await pass(30);
  expect(kind(screen.text()).unknown).toBe(true);
  await t.owner.scopes.current()!.api.listFriends().catch(() => undefined); await turn();
  const seen = kind(screen.text());
  note("any other request while unknown", { seen, deleteScreen: screen.text().includes(words.DELETE_TITLE) });
  expect(seen.ended).toBe(false);
});

it("PROBE the app is closed while the request is out, and started again: what does it say?", async () => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  const good = t.answers.get(DEL)!;
  t.answers.set(DEL, async () => { await good(); return new Promise<Response>(() => undefined); });
  screen.tap(words.DELETE_FOR_GOOD); await turn();
  const kept = new Map(t.disk.data);
  screen.render(null);
  const again = await app({ storage: Object.assign(Object.create(Object.getPrototypeOf(t.disk)), t.disk) });
  expect(kept.has(KEY)).toBe(true);
  again.server.dead.add(again.auth.token() ?? "");
  again.answers.set("POST /v1/session/renew", () => jsonResponse({ error: "unauthorized" }, 401));
  const next = await again.start(); await turn();
  note("started again", { kind: kind(next.text()), deletes: again.count(DEL) });
  expect(kind(next.text()).ended).toBe(false);
});
