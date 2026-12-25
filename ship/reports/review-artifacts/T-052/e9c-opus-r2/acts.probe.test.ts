// Review only, T-052 E9: accidents, two things at once, and what is left on the phone after the 200.
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { safetyOutboxFor } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { DEL, ERASE_BY, FRIEND, KEY, Socket, app, back, deferred, fakes, jsonResponse, no, ok, pass, press, pressBack, reach, said, sessionOf, toDelete, turn, unfake, type App, type Screen } from "./app";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
beforeEach(() => fakes());
afterEach(unfake);

const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const GOOD = words.deletedText(ERASE_BY);
const KEEP = words.KEEP_ACCOUNT, GO = words.DELETE_FOR_GOOD;
const all = words.DELETE_SENTENCES.join("\n");
const held = (t: App) => { const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); return wait; };
const fire = (host: any) => (host.props.onClick ?? host.props.onPress)({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
const on = (screen: Screen) => screen.text().includes(words.DELETE_TITLE);

describe("by accident", () => {
  it("a double tap on the entrance, on `Delete it instead` and on the suspended screen deletes nothing", async () => {
    const t = await app(); const screen = await t.start();
    await press(screen, "Settings"); await press(screen, words.DELETE_ENTRY); screen.tap(GO); await turn();
    expect([on(screen), t.count(DEL)]).toEqual([true, 0]);
    await press(screen, KEEP); await press(screen, "Sign out on this phone"); await pass(520); await press(screen, words.DELETE_INSTEAD);
    screen.tap(GO); await turn();
    expect([on(screen), t.count(DEL)]).toEqual([true, 0]);
    await press(screen, KEEP);
    t.server.barred = { status: "suspended", until: null, reason: "spam" }; t.auth.suspended(t.auth.token()!); await turn();
    await press(screen, words.DELETE_ENTRY); screen.tap(GO); await turn();
    expect([on(screen), t.count(DEL)]).toEqual([true, 0]);
  });
  it("two taps in one moment: one request; nothing answers while it is out; back does nothing", async () => {
    const t = await app(); const screen = await t.start(); await toDelete(screen);
    const wait = held(t); const button = screen.button(GO)!;
    fire(button); fire(button); await turn();
    expect([t.count(DEL), on(screen), reach(screen).buttons, t.sent.at(-1)!.body]).toEqual([1, true, [`${KEEP} (off)`, `${GO} (off)`], undefined]);
    expect([await pressBack(), on(screen), t.count(DEL)]).toEqual([true, true, 1]);
    await t.auth.signOut(); await t.auth.deleteAccount(); await turn();
    expect([t.count("DELETE /v1/session"), t.count(DEL), t.disk.data.has(KEY)]).toEqual([0, 1, true]);
    wait.resolve(ok()); await turn(); await turn();
    expect([screen.text().includes(GOOD), t.disk.data.has(KEY), t.count("DELETE /v1/session"), t.auth.token()]).toEqual([true, false, 0, null]);
  });
  it.each(["Keep", "back"])("PROBE `Delete for good` and %s in one moment, before React has drawn: the request is out, so the screen stays", async (way) => {
    const t = await app(); const screen = await t.start(); await toDelete(screen);
    const wait = held(t); const button = screen.button(GO)!, keep = screen.button(KEEP)!;
    fire(button); if (way === "Keep") fire(keep); else back.at(-1)!(); await turn();
    const seen = { sent: t.count(DEL), on: on(screen), deletion: t.auth.getView().deletion };
    wait.resolve(ok()); await turn();
    note(`delete and ${way}`, { seen, good: screen.text().includes(GOOD) });
    expect(seen).toEqual({ sent: 1, on: true, deletion: "sending" });
  });
  it("from the waiting screen and the setup, also in a too old app: `Sign out`, `Delete it instead`, and it goes", async () => {
    for (const [status, error] of [[500, "internal"], [404, "not_found"], [403, "client_too_old"]] as const) {
      const t = await app(); t.answers.set("GET /v1/me/profile", () => no(status, error)); const screen = await t.start();
      if (error === "client_too_old") await press(screen, "Not now");
      await press(screen, "Sign out on this phone"); await pass(520); await press(screen, words.DELETE_INSTEAD); await pass(520); await press(screen, GO);
      expect([error, screen.text().includes(GOOD), t.count("DELETE /v1/session")]).toEqual([error, true, 0]);
      screen.render(null);
    }
  });
  it("a late tap: the buttons of a screen that is gone do nothing", async () => {
    const t = await app(); const screen = await t.start(); await toDelete(screen);
    const button = screen.button(GO)!; await press(screen, KEEP); fire(button); await turn();
    await press(screen, words.DELETE_ENTRY); await pass(520); const second = screen.button(GO)!; await pressBack(); fire(second); await turn();
    expect([t.count(DEL), on(screen), back.length]).toEqual([0, false, 0]);
    await press(screen, words.DELETE_ENTRY); await pass(520); const third = screen.button(GO)!; await t.ring(); fire(third); await turn();
    expect([t.count(DEL), on(screen), screen.text().includes("is calling you")]).toEqual([0, false, true]);
  });
});

describe("two things at once", () => {
  it.each(["503", "200"])("a call that rings while the request is out, answer %s", async (kind) => {
    const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
    const wait = held(t); screen.tap(GO); await turn(); const live = await t.ring();
    const during = { del: on(screen), call: screen.text().includes("is calling you"), reach: reach(screen).buttons };
    wait.resolve(kind === "503" ? no(503, "unavailable") : ok()); await turn(); await turn();
    note(`ring during, ${kind}`, { during, after: reach(screen).buttons, unknown: screen.text().includes(words.DELETE_UNKNOWN_TEXT) });
    if (kind === "200") return expect(screen.text()).toContain(GOOD);
    expect([on(screen), screen.text().includes("is calling you"), screen.text().includes(words.DELETE_UNKNOWN_TEXT)]).toEqual([false, true, true]);
    await t.giveUp(live); await pass(520);
    if (reach(screen).buttons.includes("Close")) await press(screen, "Close");
    const from = said.length;
    await t.front(); await turn();
    note("the line after the call", { shown: screen.text().includes(words.DELETE_UNKNOWN_TEXT), said: said.slice(from), lives: reach(screen).lives, deletion: t.auth.getView().deletion });
  });
  it("PROBE the screen is taken down and built anew while the request is out: does the person see that it runs?", async () => {
    const t = await app(); const screen = await t.start(); await toDelete(screen);
    const wait = held(t); screen.tap(GO); await turn(); screen.render(null);
    const again = await t.start();
    const seen = { deleting: again.text().includes(words.DELETING_TEXT), buttons: reach(again).buttons };
    await press(again, "Settings"); await press(again, "Sign out on this phone"); await pass(520);
    await press(again, account.SIGN_OUT_FOR_GOOD);
    const after = { signedIn: t.auth.token() !== null, asks: again.text().includes(account.SIGN_OUT_TEXT) };
    wait.resolve(no(503, "unavailable")); await turn();
    note("built anew", { seen, after, unknown: again.text().includes(words.DELETE_UNKNOWN_TEXT) });
    expect(seen.deleting).toBe(true);
  });
  it("PROBE the same for a suspended person whose request gets no answer", async () => {
    const t = await app(); t.server.barred = { status: "suspended", until: null, reason: "spam" };
    const screen = await t.start(); await turn(); await toDelete(screen, true);
    const wait = held(t); screen.tap(GO); await turn(); screen.render(null);
    const again = await t.start(); wait.resolve(no(503, "unavailable")); await turn();
    note("suspended, built anew", { deletion: t.auth.getView().deletion, shown: again.text().includes(words.DELETE_UNKNOWN_TEXT) });
    expect(again.text()).toContain(words.DELETE_UNKNOWN_TEXT);
  });
  it.each(["comes", "is lifted"])("PROBE a suspension %s while the request is out: the screen stays, and is it said twice?", async (way) => {
    const t = await app(); const bar = { status: "suspended", until: null, reason: "spam" };
    if (way === "is lifted") t.server.barred = bar;
    const screen = await t.start(); await turn(); await toDelete(screen, way === "is lifted");
    const wait = held(t); screen.tap(GO); await turn();
    if (way === "comes") { t.server.barred = bar; t.auth.suspended(t.auth.token()!); } else { t.server.barred = null; void t.auth.checkAccount(); }
    await turn(); await turn();
    const during = { on: on(screen), buttons: reach(screen).buttons, times: said.filter((one) => one === all).length };
    wait.resolve(no(503, "unavailable")); await turn();
    const failed = { on: on(screen), unknown: screen.text().includes(words.DELETE_UNKNOWN_TEXT), barred: t.auth.getView().barred !== null };
    await pass(520); t.answers.set(DEL, ok); await press(screen, GO);
    note(`suspension ${way}`, { during, failed, good: screen.text().includes(GOOD) });
    expect([during.on, during.buttons, failed.on, failed.unknown, screen.text().includes(GOOD)]).toEqual([true, [`${KEEP} (off)`, `${GO} (off)`], true, true, true]);
    expect(during.times).toBe(1);
  });
  it.each(["200", "401", "503", "never"])("a 401 to another request while the deletion is out, then %s: always released, never for the next account", async (end) => {
    const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
    const wait = held(t); screen.tap(GO); await turn(); t.die("x"); t.server.dead.add(t.auth.token()!);
    await t.owner.scopes.current()!.api.listFriends().catch(() => undefined); await turn();
    expect([on(screen), t.disk.data.has(KEY), t.auth.getView().deletion]).toEqual([true, true, "sending"]);
    if (end === "never") await pass(10_200); else wait.resolve(end === "200" ? ok() : no(Number(end), end === "401" ? "unauthorized" : "unavailable"));
    await turn(); await turn();
    expect([t.auth.token(), t.disk.data.has(KEY), screen.text().includes(end === "200" ? GOOD : account.SESSION_ENDED_TEXT)]).toEqual([null, false, true]);
    await t.auth.register({ handle: "second_one", declaredAdult: true, acceptedTerms: true }); await turn(); await turn();
    expect([t.auth.token(), t.auth.getView().deletion, t.auth.getView().state.kind]).toEqual([sessionOf("B").sessionToken, null, "signedIn"]);
    t.answers.set(DEL, () => no(503, "unavailable")); await t.auth.deleteAccount(); await turn();
    expect([t.auth.getView().state.kind, t.auth.getView().deletion]).toEqual(["signedIn", "unknown"]);
  }, 20_000);
});

describe("after the 200", () => {
  it("nothing is left but the install id, nothing is sent, no socket and no timer comes back; a new account is new", async () => {
    const t = await app(); const screen = await t.start(); await t.online();
    safetyOutboxFor(t.owner.scopes.current()!)!.keep({ kind: "block", accountId: FRIEND } as never, "calm_fox"); await turn();
    const old = t.auth.token()!; const scope = t.owner.scopes.current()!;
    await toDelete(screen); await press(screen, GO); await turn();
    const from = t.sent.length; const sockets = Socket.all.length;
    void scope; await t.front(); await pass(2500);
    expect([[...t.disk.data.keys()], t.lines(from), Socket.all.length - sockets, t.owner.scopes.current()]).toEqual([["yaarian.installId"], [], 0, null]);
    expect([reach(screen).buttons.filter((one) => /Close|block/i.test(one)), said.filter((one) => one === GOOD).length]).toEqual([[], 1]);
    await t.auth.register({ handle: "second_one", declaredAdult: true, acceptedTerms: true }); await turn(); await turn();
    expect([screen.text().includes("deleted"), t.auth.getView().goodNews, t.sent.slice(from).some(({ token }) => token === old), t.auth.token()]).toEqual([false, false, false, sessionOf("B").sessionToken]);
    await t.auth.signOut(); await turn(); await turn();
    expect([screen.text().includes("Your account is deleted"), t.count("DELETE /v1/session", from)]).toEqual([false, 1]);
  });
  it("PROBE the phone cannot erase: the words, the retry; and what does a new start say?", async () => {
    const t = await app(); const screen = await t.start(); await toDelete(screen);
    const clear = jest.spyOn(t.store, "clear").mockRejectedValue(new Error("locked"));
    const from = said.length; await press(screen, GO);
    note("cannot erase", { text: screen.text(), said: said.slice(from), lives: reach(screen).lives });
    expect(screen.text()).toContain(words.DELETED_UNERASED_TEXT);
    clear.mockRestore(); await press(screen, "Try again"); await turn();
    expect([screen.text().includes(GOOD), t.disk.data.has(KEY), t.count("DELETE /v1/session")]).toEqual([true, false, 0]);
  });
  it("PROBE the date cannot be written: the app is not stuck", async () => {
    const t = await app(); const screen = await t.start(); await toDelete(screen);
    jest.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(() => { throw new RangeError("dateStyle"); });
    screen.tap(GO); const lost: unknown[] = []; const hear = (e: unknown) => void lost.push(e); process.on("unhandledRejection", hear);
    await turn(); await turn(); process.off("unhandledRejection", hear);
    note("no date", { deletion: t.auth.getView().deletion, state: t.auth.getView().state.kind, key: t.disk.data.has(KEY), buttons: reach(screen).buttons });
    expect(t.auth.getView().deletion).not.toBe("sending");
  });
  it.each(["en-US", "de-DE", "ar-EG", "hi-IN", "fa-IR"])("the date in %s", (language) => {
    note(language, new Date(ERASE_BY).toLocaleDateString(language, { dateStyle: "long" }));
  });
});

describe("what is said, and what is out of reach", () => {
  it.each(["ios", "android"] as const)("%s: each sentence once and by itself; the words come into lines that were there; nothing beneath", async (os) => {
    unfake(); fakes(os);
    const t = await app(); const screen = await t.start(); await press(screen, "Settings");
    const from = said.length; await press(screen, words.DELETE_ENTRY);
    const before = reach(screen, os);
    expect(before.buttons).toEqual([KEEP, GO]);
    expect(before.lives).toEqual([...words.DELETE_SENTENCES, ""]);
    await pass(520); const wait = held(t); screen.tap(GO); await turn(); const during = reach(screen, os).lives.at(-1);
    wait.resolve(no(503, "unavailable")); await turn(); const after = reach(screen, os).lives.at(-1);
    t.answers.set(DEL, () => no(503, "unavailable")); await press(screen, GO);
    expect([during, after]).toEqual([words.DELETING_TEXT, words.DELETE_UNKNOWN_TEXT]);
    expect(said.slice(from)).toEqual(os === "android" ? [] : [all, words.DELETING_TEXT, words.DELETE_UNKNOWN_TEXT, words.DELETING_TEXT, words.DELETE_UNKNOWN_TEXT]);
    await press(screen, words.NOT_NOW_INSTEAD);
    expect([screen.text().includes(words.DELETE_UNKNOWN_TEXT), t.auth.getView().deletion, back.length]).toEqual([false, null, 0]);
  });
  it.each(["ios", "android"] as const)("%s: the good news is read on the first screen, once", async (os) => {
    unfake(); fakes(os);
    const t = await app(); const screen = await t.start(); await toDelete(screen); const from = said.length;
    const born = new Map<number, string>();
    const look = () => screen.hosts().filter(({ props }) => props.accessibilityLiveRegion === "polite").forEach((host) => { if (!born.has(host.id)) born.set(host.id, screen.words(host)); });
    const stop = t.auth.subscribe(() => queueMicrotask(look)); screen.tap(GO); await turn(); look(); stop();
    const line = screen.hosts().find((host) => host.props.accessibilityLiveRegion === "polite" && screen.words(host) === GOOD);
    expect([said.slice(from).filter((one) => one === GOOD).length, line !== undefined, born.get(line!.id)]).toEqual([os === "ios" ? 1 : 0, true, ""]);
  });
  it("a too old app: the notice does not stand in the way, and it can delete", async () => {
    const t = await app(); t.answers.set("GET /v1/me/profile", () => no(403, "client_too_old")); const screen = await t.start(); await turn();
    note("too old", reach(screen).buttons);
    await press(screen, "Not now");
    note("too old, lifted", reach(screen).buttons);
  });
  it("a slow save beside the deletion: the key does not come back", async () => {
    const t = await app({ signedIn: false }); await t.start();
    const slow = deferred<void>(); t.disk.gates.set(`set ${KEY}`, slow.promise);
    await t.auth.register({ handle: "second_one", declaredAdult: true, acceptedTerms: true }); await turn();
    const done = t.auth.deleteAccount(); await turn(); slow.resolve(); await done; await turn();
    expect([t.disk.data.has(KEY), t.auth.getView().state.kind, t.auth.getView().goodNews]).toEqual([false, "signedOut", true]);
  });
});
void jsonResponse;
