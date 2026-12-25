// Review only, T-052 E9c: a suspended person deletes, the suspension is lifted while the request is out. Is the app still drawn?
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { DEL, app, deferred, fakes, no, ok, pass, press, reach, said, toDelete, turn, unfake, type App, type Screen } from "./app";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
beforeEach(() => fakes());
afterEach(unfake);

const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const GO = words.DELETE_FOR_GOOD;
const bar = { status: "suspended", until: null, reason: "spam" };
const look = (t: App, screen: Screen) => ({ errors: screen.errors.map((error) => String((error as Error)?.message ?? error).slice(0, 200)), del: screen.text().includes(words.DELETE_TITLE), length: screen.text().length, state: t.auth.getView().state.kind, deletion: t.auth.getView().deletion, barred: t.auth.getView().barred !== null });

it("suspended, the request is out, the suspension is lifted, then 503", async () => {
  const t = await app(); t.server.barred = bar; const screen = await t.start(); await turn(); await toDelete(screen, true);
  const from = said.length; const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); screen.tap(GO); await turn();
  const steps: unknown[] = [["sending", look(t, screen)]];
  t.server.barred = null; await t.auth.checkAccount(); await turn(); await turn(); steps.push(["lifted", look(t, screen)]);
  wait.resolve(no(503, "unavailable")); await turn(); await turn(); steps.push(["503", look(t, screen), reach(screen).buttons]);
  await pass(520); steps.push(["later", look(t, screen)]);
  note("lifted", { steps, said: said.slice(from) });
  t.answers.set(DEL, ok); await press(screen, GO); note("end", look(t, screen));
  expect(screen.errors).toEqual([]);
});

it("not suspended, the request is out, a suspension comes, then 503", async () => {
  const t = await app(); const screen = await t.start(); await turn(); await toDelete(screen);
  const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); screen.tap(GO); await turn();
  t.server.barred = bar; t.auth.suspended(t.auth.token()!); await turn(); await turn();
  const during = look(t, screen); wait.resolve(no(503, "unavailable")); await turn(); await turn();
  note("comes", { during, after: look(t, screen) }); expect(screen.errors).toEqual([]);
});
