// Review only, T-052 E9c: the second request, seen in the real app root with React's own effects.
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { DEL, ERASE_BY, KEY, Socket, app, deferred, fakes, jsonResponse, no, ok, pass, press, pressBack, reach, said, toDelete, turn, unfake, type App, type Screen } from "./app";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
beforeEach(() => fakes());
afterEach(unfake);

const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const GOOD = words.deletedText(ERASE_BY);
const GO = words.DELETE_FOR_GOOD;
const all = words.DELETE_SENTENCES.join("\n");
const on = (screen: Screen) => screen.text().includes(words.DELETE_TITLE);
const kind = (screen: Screen) => ({ del: on(screen), unknown: screen.text().includes(words.DELETE_UNKNOWN_TEXT), ended: screen.text().includes(account.SESSION_ENDED_TEXT), deleted: screen.text().includes(GOOD) });
const other = async (t: App) => { await t.owner.scopes.current()!.api.listFriends().catch(() => undefined); await turn(); };
const bar = { status: "suspended", until: null, reason: "spam" };
const times = (text: string, from = 0) => said.slice(from).filter((one) => one === text).length;

it("a held 401, no answer, second request: what is said in between, and is the screen the same one?", async () => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  const first = deferred<Response>(), second = deferred<Response>(); const waits = [first, second]; let n = 0;
  t.answers.set(DEL, () => waits[n++]!.promise);
  const from = said.length; screen.tap(GO); await turn();
  const title = () => screen.hosts().filter((host) => screen.words(host) === words.DELETE_TITLE).at(-1)!.id;
  const before = title();
  t.server.dead.add(t.auth.token()!); await other(t);
  const looks: string[] = [];
  const stop = t.auth.subscribe(() => looks.push(String(t.auth.getView().deletion)));
  first.resolve(no(503, "unavailable")); await turn(); await turn(); stop();
  const during = { views: looks, said: said.slice(from), sent: t.count(DEL), same: title() === before, buttons: reach(screen).buttons };
  second.resolve(ok()); await turn(); await turn();
  note("second request", { during, end: kind(screen), said: said.slice(from) });
  expect([t.count(DEL), kind(screen).deleted, during.same]).toEqual([2, true, true]);
  expect(during.said).toEqual([words.DELETING_TEXT]);
});

it.each(["503", "200", "401"])("a call on top after the failure; then a 401 to another request, and the second request gets %s", async (end) => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  t.answers.set(DEL, () => no(503, "unavailable"));
  const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise);
  screen.tap(GO); await turn(); await t.ring(); wait.resolve(no(503, "unavailable")); await turn(); await turn();
  const top = { ...kind(screen), buttons: reach(screen).buttons };
  const second = deferred<Response>(); t.answers.set(DEL, () => second.promise);
  t.server.dead.add(t.auth.token()!); await other(t);
  const during = { ...kind(screen), buttons: reach(screen).buttons };
  second.resolve(end === "200" ? ok() : no(Number(end), end === "401" ? "unauthorized" : "unavailable")); await turn(); await turn();
  const after = { ...kind(screen), call: screen.text().includes("is calling you"), buttons: reach(screen).buttons };
  note(`call on top, second ${end}`, { top, during, after, sent: t.count(DEL) });
  if (end === "503") expect(after.del).toBe(false); // "a call that rings after the failure is on top and can be taken"
});

it("a call on top of `We don't know`, a new screen of the app: which of them is on top?", async () => {
  const t = await app(); const screen = await t.start(); await toDelete(screen);
  const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise);
  screen.tap(GO); await turn(); screen.render(null); const again = await t.start(); await t.ring();
  const during = { ...kind(again), buttons: reach(again).buttons };
  wait.resolve(no(503, "unavailable")); await turn(); await turn();
  const after = { ...kind(again), buttons: reach(again).buttons };
  note("built anew, call during, 503", { during, after });
  expect(after.del).toBe(false);
});

it("a call that rings after the failure, with the screen open: on top, declined in reach; after it the line, no request by itself", async () => {
  const t = await app(); const screen = await t.start(); await toDelete(screen);
  t.answers.set(DEL, () => no(503, "unavailable")); await press(screen, GO);
  const live = await t.ring(); await turn();
  const top = { ...kind(screen), buttons: reach(screen).buttons };
  await t.giveUp(live); await pass(520); if (reach(screen).buttons.includes("Close")) await press(screen, "Close");
  const later = { ...kind(screen), buttons: reach(screen).buttons };
  note("call after failure", { top, later, sent: t.count(DEL) });
  expect([top.del, top.buttons.includes("Decline"), later.unknown, t.count(DEL)]).toEqual([false, true, true, 1]);
  // From the line: the way back, `Not now`, and the next 401 asks nothing.
  await press(screen, words.DELETE_ENTRY); expect(reach(screen).buttons.slice(0, 2)).toEqual([words.NOT_NOW_INSTEAD, GO]);
  await pressBack(); expect([on(screen), t.auth.getView().deletion]).toEqual([false, null]);
  t.server.dead.add(t.auth.token()!); await other(t); await turn();
  expect([kind(screen).ended, t.count(DEL), t.disk.data.has(KEY)]).toEqual([true, 1, false]);
});

it("`Not now` drawn and tapped in the step in which a 401 starts the second request: nothing closes", async () => {
  const t = await app(); const screen = await t.start(); await toDelete(screen);
  t.answers.set(DEL, () => no(503, "unavailable")); await press(screen, GO);
  const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); const button = screen.button(words.NOT_NOW_INSTEAD)!;
  void t.auth.sessionRejected(t.auth.token()!); (button.props.onClick ?? button.props.onPress)({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
  await turn(); expect([on(screen), t.auth.getView().deletion, t.count(DEL)]).toEqual([true, "sending", 2]);
  wait.resolve(no(401, "unauthorized")); await turn(); await turn(); expect(kind(screen)).toEqual({ del: false, unknown: false, ended: true, deleted: false });
});

it("the early `active`: asked just after the app gave up, before the server is done", async () => {
  const t = await app(); const screen = await t.start(); await t.online(); await toDelete(screen);
  t.answers.set(DEL, () => no(503, "unavailable")); await press(screen, GO);
  const from = said.length; const last = Socket.all.at(-1)!; last.open = false; last.onclose?.(); await turn(); await turn();
  const read = { ...kind(screen), buttons: reach(screen).buttons, said: said.slice(from), deletion: t.auth.getView().deletion };
  t.die(t.auth.token()!); await other(t); await turn();
  note("early active", { read, end: kind(screen), sent: t.count(DEL) });
  expect(kind(screen).ended).toBe(true);
});

it("how often: the account is gone, the deletion always answers 503, 100 seconds of an open app", async () => {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask", "performance"] });
  try {
    const go = async (ms: number) => { for (let gone = 0; gone < ms; gone += 250) await jest.advanceTimersByTimeAsync(250); };
    const made = app(); await go(500); const t = await made; const starting = t.start(); await go(500); const screen = await starting;
    const last = Socket.all.at(-1)!; last.open = true; last.onopen?.(); await go(500);
    screen.tap("Settings"); await go(250); screen.tap(words.DELETE_ENTRY); await go(750);
    t.answers.set(DEL, () => no(503, "unavailable")); screen.tap(GO); await go(250);
    const refuse = () => Socket.all.filter((one) => !one.closed && !one.open && one.onclose !== null).forEach((one) => { const heard = one.onclose; one.onclose = null; heard?.(); });
    t.server.dead.add(t.auth.token()!); last.open = false; const heard = last.onclose; last.onclose = null; heard?.();
    const from = said.length; const at = t.sent.length;
    for (let n = 0; n < 400; n += 1) { await go(250); refuse(); }
    note("100 seconds", { deletes: t.count(DEL, at), all: t.lines(at).reduce<Record<string, number>>((sum, line) => ({ ...sum, [line]: (sum[line] ?? 0) + 1 }), {}), said: said.length - from, end: kind(screen) });
    expect(t.count(DEL, at)).toBeLessThan(15);
  } finally { jest.useRealTimers(); }
}, 60_000);

it.each(["suspended", "not suspended"])("a person whose failure stands, %s: a suspension comes or goes, nothing is read twice, back works", async (start) => {
  const t = await app(); if (start === "suspended") t.server.barred = bar;
  const screen = await t.start(); await turn(); const before = said.length; await toDelete(screen, start === "suspended");
  t.answers.set(DEL, () => no(503, "unavailable")); await press(screen, GO);
  const own = kind(screen); const from = said.length;
  if (start === "suspended") { t.server.barred = null; await t.auth.checkAccount(); } else { t.server.barred = bar; t.auth.suspended(t.auth.token()!); }
  await turn(); await turn();
  const next = { ...kind(screen), said: said.slice(from), deletion: t.auth.getView().deletion, barred: t.auth.getView().barred !== null, buttons: reach(screen).buttons };
  note(`failure, ${start}`, { own, next, once: said.slice(before).filter((one) => one.startsWith(words.DELETE_SENTENCES[0]!)).length });
  expect([own.unknown, next.del]).toEqual([true, true]);
  await pressBack(); await turn(); expect(on(screen)).toBe(false);
  note(`after back, ${start}`, { buttons: reach(screen).buttons, text: screen.text().slice(0, 160) });
});

it("the app beneath is out of reach on both systems, sending and unknown; a crash between clearing and the sentence", async () => {
  const t = await app(); const screen = await t.start(); await toDelete(screen);
  const wait = deferred<Response>(); t.answers.set(DEL, () => wait.promise); screen.tap(GO); await turn();
  const sending = [reach(screen).buttons, reach(screen, "android").buttons];
  wait.resolve(no(503, "unavailable")); await turn();
  expect([sending, reach(screen).buttons, reach(screen, "android").buttons]).toEqual([[[`${words.KEEP_ACCOUNT} (off)`, `${GO} (off)`], [`${words.KEEP_ACCOUNT} (off)`, `${GO} (off)`]], [words.NOT_NOW_INSTEAD, GO], [words.NOT_NOW_INSTEAD, GO]]);
  // The store fails twice, then forgets: the date is still told, and no request goes out for it.
  t.answers.set(DEL, ok); const clear = jest.spyOn(t.store, "clear").mockRejectedValue(new Error("locked")); const from = said.length;
  await press(screen, GO); const failed = [screen.text().includes(words.DELETED_UNERASED_TEXT), times(words.DELETED_UNERASED_TEXT, from)];
  await press(screen, "Try again"); const twice = [screen.text().includes(words.DELETED_UNERASED_TEXT), times(words.DELETED_UNERASED_TEXT, from)];
  const at = t.sent.length; clear.mockRestore(); await press(screen, "Try again");
  note("store fails", { failed, twice, end: kind(screen), lines: t.lines(at) });
  expect([failed[0], kind(screen).deleted, t.disk.data.has(KEY), t.lines(at)]).toEqual([true, true, false, []]);
});

it("no tap, no request: a start with a dead key, a 401 during a sign-out, a 401 for the last account after a new registration", async () => {
  const t = await app(); t.server.dead.add(t.auth.token() ?? ""); const screen = await t.start(); await turn();
  const old = "a".repeat(8); void old;
  await t.auth.register({ handle: "second_one", declaredAdult: true, acceptedTerms: true }); await turn(); await turn();
  t.answers.set(DEL, () => no(503, "unavailable")); await t.auth.deleteAccount(); await turn();
  const mine = t.auth.token()!; await t.auth.signOut(); await turn();
  t.answers.set("POST /v1/accounts", () => jsonResponse({ ...(jest.requireActual("./world") as any).sessionOf("C"), ageAssurance: "declared" }, 201));
  await t.auth.register({ handle: "third_one", declaredAdult: true, acceptedTerms: true }); await turn(); await turn();
  const at = t.count(DEL); void t.auth.sessionRejected(mine); await turn();
  expect([t.auth.getView().deletion, t.auth.token() !== null, t.auth.token() !== mine]).toEqual([null, true, true]);
  t.server.dead.add(t.auth.token()!); await other(t); await turn();
  expect([t.count(DEL) - at, t.auth.token()]).toEqual([0, null]); void screen; void all;
});
