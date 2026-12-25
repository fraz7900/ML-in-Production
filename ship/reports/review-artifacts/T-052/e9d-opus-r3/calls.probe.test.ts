// Review only, T-052 E9d: a call that is up, comes or goes at every end of the two deletion requests, in the real app root.
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { SESSION_ENDED_TEXT } from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import { overlayShown } from "../../projects/yaarian/apps/mobile/src/viewmodel/callUi";
import { DEL, app, deferred, fakes, no, ok, pass, press, reach, toDelete, turn, unfake, type App, type Screen } from "./app";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
beforeEach(() => fakes());
afterEach(unfake);

const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const GO = words.DELETE_FOR_GOOD;
const callUp = (t: App) => { const scope = t.owner.scopes.current(); return scope !== null && overlayShown(t.calls().controller!.snapshot()); };
const look = (t: App, screen: Screen) => ({ del: screen.text().includes(words.DELETE_TITLE), up: callUp(t), deletion: t.auth.getView().deletion, state: t.auth.getView().state.kind, buttons: reach(screen).buttons, sent: t.count(DEL) });
const held = (t: App) => { const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); return wait; };
/** Our 401 to another request. The key is dead only for the calls that the probe itself makes, so that the call's own poll does not end the call. */
const refuse = async (t: App) => { void t.auth.sessionRejected(t.auth.token()!); await turn(); await turn(); };
const answer = (kind: string) => (kind === "200" ? ok() : no(Number(kind), kind === "401" ? "unauthorized" : kind === "429" ? "rate_limited" : "unavailable"));

const STAGES = ["before the first ends", "while the second is out", "on top of the failure, then the second"] as const;
for (const stage of STAGES) for (const end of ["503", "429", "200", "401"]) for (const rebuilt of [false, true]) for (const goes of [false, true]) {
  if (goes && end !== "503") continue;
  it(`call ${stage}, end ${end}${rebuilt ? ", screen built anew" : ""}${goes ? ", the call goes before the end" : ""}`, async () => {
    const t = await app(); let screen = await t.start(); await t.online(); await toDelete(screen);
    const first = held(t); screen.tap(GO); await turn();
    if (rebuilt) { screen.render(null); screen = await t.start(); }
    let live: { id: string } | null = null;
    if (stage === STAGES[2]) {
      live = await t.ring(); first.resolve(no(503, "unavailable")); await turn(); await turn();
      expect(look(t, screen)).toMatchObject({ del: false, up: true, deletion: "unknown" });
    } else if (stage === STAGES[0]) live = await t.ring();
    const second = held(t);
    await refuse(t);
    if (stage !== STAGES[2]) { first.resolve(no(503, "unavailable")); await turn(); await turn(); }
    const during = look(t, screen);
    expect(during).toMatchObject({ del: true, deletion: "sending", sent: 2 });
    expect(during.buttons).toEqual([`${words.KEEP_ACCOUNT} (off)`, `${GO} (off)`]);
    live ??= await t.ring();
    if (goes) { await t.giveUp(live); await pass(520); }
    const was = callUp(t);
    second.resolve(answer(end)); await turn(); await turn();
    const after = look(t, screen);
    note(`${stage} ${end} ${rebuilt} ${goes}`, { during, was, after });
    if (end === "200" || end === "401") {
      expect([after.state, after.del, screen.text().includes(end === "200" ? "Your account is deleted" : SESSION_ENDED_TEXT)]).toEqual(["signedOut", false, true]);
      return;
    }
    expect(after).toMatchObject({ up: was, del: !was, deletion: "unknown", sent: 2 });
    expect(after.buttons.includes(words.NOT_NOW_INSTEAD)).toBe(!was);
    expect(screen.errors).toEqual([]);
  });
}

it("the older probe's way: the key is dead for everything, the call's own requests too: who ends the call?", async () => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  const first = held(t); screen.tap(GO); await turn(); await t.ring(); first.resolve(no(503, "unavailable")); await turn(); await turn();
  const top = look(t, screen); const second = held(t); const at = t.sent.length;
  const seen: unknown[] = []; const stop = t.calls().controller!.subscribe(() => seen.push({ s: t.calls().controller!.snapshot(), after: t.lines(at) }));
  t.server.dead.add(t.auth.token()!); await t.owner.scopes.current()!.api.listFriends().catch(() => undefined); await turn(); await turn();
  const during = look(t, screen); second.resolve(no(503, "unavailable")); await turn(); await turn(); stop();
  note("dead for everything", { top, during, after: look(t, screen), seen, lines: t.lines(at) });
});

it("a dead key, the call on top ends: what does the person see and can the person get out?", async () => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  const first = held(t); screen.tap(GO); await turn(); const live = await t.ring(); first.resolve(no(503, "unavailable")); await turn(); await turn();
  t.answers.set(DEL, () => no(503, "unavailable")); await refuse(t); const top = look(t, screen);
  await t.giveUp(live); await pass(520); if (reach(screen).buttons.includes("Close")) await press(screen, "Close");
  const line = { ...look(t, screen), line: screen.text().includes(words.DELETE_UNKNOWN_TEXT) };
  t.server.dead.add(t.auth.token()!); await press(screen, "Requests"); const next = look(t, screen);
  if (next.del) await press(screen, words.NOT_NOW_INSTEAD);
  note("after the call", { top, line, next, end: look(t, screen), ended: screen.text().includes(SESSION_ENDED_TEXT) });
  expect([top.up, top.del, line.line]).toEqual([true, false, true]);
});
