// Review only, T-052 E9d: what a screen reader hears when a suspension comes or goes; and how long the doubt lives in the app root.
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { DEL, Socket, app, deferred, fakes, no, press, reach, said, toDelete, turn, unfake, type Screen } from "./app";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
beforeEach(() => fakes());
afterEach(unfake);
const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const GO = words.DELETE_FOR_GOOD;
const bar = { status: "suspended", until: null, reason: "spam" };
const lives = (screen: Screen) => screen.hosts().filter(({ props }) => props.accessibilityLiveRegion === "polite").map((host) => ({ id: host.id, words: screen.words(host) })).filter((one) => words.DELETE_SENTENCES.includes(one.words) || [words.DELETING_TEXT, words.DELETE_UNKNOWN_TEXT].includes(one.words));

for (const os of ["ios", "android"] as const) for (const way of ["comes", "goes"]) for (const when of ["sending", "unknown"]) {
  it(`${os}: a suspension ${way} while ${when}`, async () => {
    unfake(); fakes(os);
    const t = await app(); if (way === "goes") t.server.barred = bar;
    const screen = await t.start(); await turn(); const start = said.length; await toDelete(screen, way === "goes");
    const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); screen.tap(GO); await turn();
    if (when === "unknown") { wait.resolve(no(503, "unavailable")); await turn(); await turn(); }
    const from = said.length; const old = lives(screen);
    if (way === "comes") { t.server.barred = bar; t.auth.suspended(t.auth.token()!); } else { t.server.barred = null; void t.auth.checkAccount(); }
    await turn(); await turn();
    const now = lives(screen); const fresh = now.filter((one) => !old.some(({ id, words: text }) => id === one.id && text === one.words)).map((one) => one.words);
    note(`${os} ${way} ${when}`, { opening: said.slice(start, from), said: said.slice(from), newLines: fresh, gone: old.length - now.length, buttons: reach(screen, os).buttons });
    expect(said.slice(from)).toEqual([]);
    expect(fresh).toEqual(way === "goes" ? [words.DELETE_SENTENCES.at(-1)] : []);
    expect(said.slice(start, from).filter((one) => one.startsWith(words.DELETE_SENTENCES[0]!))).toHaveLength(os === "ios" ? 1 : 0);
  });
}

it("opened again after `Keep`: all of it is said again, once for each coming", async () => {
  const t = await app(); const screen = await t.start(); const from = said.length;
  await toDelete(screen); await press(screen, words.KEEP_ACCOUNT); await press(screen, words.DELETE_ENTRY);
  expect(said.slice(from).filter((one) => one.startsWith(words.DELETE_SENTENCES[0]!))).toHaveLength(2);
});

it.each(["not suspended", "suspended"])("who ends the doubt later, in the app root (%s): a closing socket, the front, a renewal", async (who) => {
  let clock = 1_000_000; jest.spyOn(performance, "now").mockImplementation(() => clock);
  const t = await app(); if (who === "suspended") t.server.barred = bar; const screen = await t.start(); await turn(); if (who !== "suspended") await t.online();
  await toDelete(screen, who === "suspended"); t.answers.set(DEL, () => no(503, "unavailable")); await press(screen, GO);
  const steps: Record<string, unknown> = {}; const at = t.sent.length;
  const close = async () => { const last = Socket.all.at(-1)!; if (last.open) { last.open = false; last.onclose?.(); } await turn(); await turn(); };
  clock += 5_000; if (who !== "suspended") await close(); steps["closed at 5 s"] = t.auth.getView().deletion;
  clock += 40_000; await t.front(); steps["front at 45 s"] = t.auth.getView().deletion;
  if (who !== "suspended") { await new Promise((resolve) => setTimeout(resolve, 1500)); if (!Socket.all.at(-1)!.open) await t.online(); await close(); steps["next close"] = t.auth.getView().deletion; }
  clock += 3_700_000; await t.front(); steps["front an hour later"] = t.auth.getView().deletion;
  t.server.barred = null; await t.front(); steps["suspension over"] = t.auth.getView().deletion;
  note(`doubt, ${who}`, { steps, asked: t.lines(at) });
  if (who === "not suspended") expect(steps["next close"]).toBeNull(); else expect(steps["suspension over"]).toBeNull();
}, 20_000);
