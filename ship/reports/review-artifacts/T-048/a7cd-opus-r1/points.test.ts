// Review only, T-053 S2b: an address (invented), the call on the waiting screen and the setup, the registration's errors.
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { DEL, app, fakes, no, pass, press, reach, said, toDelete, turn, unfake, type Screen } from "./app";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../../projects/yaarian/apps/mobile/src/viewmodel/contact", () => ({ ...jest.requireActual("../../projects/yaarian/apps/mobile/src/viewmodel/contact"), CONTACT_ADDRESS: "help@example.test" }));
beforeEach(() => fakes());
afterEach(unfake);
const note = (what: string, seen: unknown) => process.stdout.write(`NOTE ${what}: ${JSON.stringify(seen)}\n`);
const ADDRESS = "help@example.test";
/** The innermost text with the address. */
const line = (screen: Screen) => screen.hosts().filter((host) => host.type !== "root" && host.type !== "#text" && screen.words(host).includes(ADDRESS)).at(-1);

it("the address: on the suspended screen, below the deletion screen, at a refused registration; selectable, no link", async () => {
  const t = await app(); const screen = await t.start(); await toDelete(screen);
  const seen: Record<string, unknown> = {};
  const look = (where: string) => { const host = line(screen); seen[where] = host === undefined ? null : { type: host.type, words: screen.words(host), selectable: host.props.selectable, press: typeof (host.props.onClick ?? host.props.onPress), role: host.props.accessibilityRole ?? null }; };
  look("delete");
  await press(screen, words.KEEP_ACCOUNT); look("settings");
  t.server.barred = { status: "suspended", until: null, reason: "spam" }; t.auth.suspended(t.auth.token()!); await turn(); await turn(); look("suspended");
  await t.auth.signOut(); await turn(); await turn();
  t.answers.set("POST /v1/accounts", () => no(403, "suspended"));
  await t.auth.register({ handle: "second_one", declaredAdult: true, acceptedTerms: true }); await turn(); look("refused");
  note("address", seen);
  expect(seen).toMatchObject({ delete: { selectable: true, press: "undefined" }, settings: null, suspended: { selectable: true, press: "undefined" }, refused: { selectable: true, press: "undefined" } });
});

it.each([["waiting", 500, "internal"], ["setup", 404, "not_found"]] as const)("a call on the %s screen: whose name, which buttons, usable after it", async (place, status, error) => {
  const t = await app(); t.answers.set("GET /v1/me/profile", () => no(status, error)); const screen = await t.start();
  const before = reach(screen); const live = await t.ring();
  const during = { text: screen.text().includes("calm_fox"), buttons: reach(screen).buttons, android: reach(screen, "android").buttons };
  await t.giveUp(live); await pass(520);
  const ended = reach(screen).buttons;
  if (ended.includes("Close")) await press(screen, "Close");
  const after = reach(screen);
  note(place, { during, ended, after: after.buttons });
  expect(during.text).toBe(true);
  expect(during.buttons).not.toContain("Sign out on this phone");
  expect(after.buttons).toEqual(before.buttons);
  await press(screen, "Sign out on this phone");
  expect(screen.text()).toContain(account.SIGN_OUT_TEXT);
});

it("a call on the waiting screen while the friends are not loaded: the name comes later, or stays unknown", async () => {
  const t = await app(); t.answers.set("GET /v1/me/profile", () => no(500, "internal")); t.answers.set("GET /v1/friendships", () => no(500, "internal"));
  const screen = await t.start(); await t.ring();
  note("no friends", { text: screen.text(), buttons: reach(screen).buttons });
  expect(reach(screen).buttons).toContain("Decline");
});

it("the setup's fields keep what was typed through a call and through a deletion screen that was closed", async () => {
  const t = await app(); t.answers.set("GET /v1/me/profile", () => no(404, "not_found")); const screen = await t.start();
  const field = () => screen.hosts().find((host) => typeof host.props.onChangeText === "function");
  const boxes = () => screen.hosts().filter((host) => host.props.accessibilityState?.selected === true || host.props.accessibilityState?.checked === true).length;
  if (field() !== undefined) { field()!.props.onChangeText("typed"); await turn(); }
  const first = { value: field()?.props.value, boxes: boxes(), buttons: reach(screen).buttons };
  const live = await t.ring(); await t.giveUp(live); await pass(520); if (reach(screen).buttons.includes("Close")) await press(screen, "Close");
  await press(screen, "Sign out on this phone"); await pass(520); await press(screen, words.DELETE_INSTEAD); await press(screen, words.KEEP_ACCOUNT);
  expect({ value: field()?.props.value, boxes: boxes(), buttons: reach(screen).buttons }).toEqual(first);
});

it.each(["ios", "android"] as const)("%s: an error of the registration stands once, is never empty between two drawings once shown, and is said once each time", async (os) => {
  unfake(); fakes(os);
  const t = await app({ signedIn: false }); const screen = await t.start();
  const errors = [no(409, "conflict"), no(409, "conflict"), no(429, "rate_limited")]; t.answers.set("POST /v1/accounts", () => errors.shift()!);
  const form = { handle: "second_one", declaredAdult: true, acceptedTerms: true };
  const from = said.length; const seen: string[] = [];
  const lives = () => reach(screen, os).lives.filter((one) => one !== "").join("|");
  const stop = t.auth.subscribe(() => queueMicrotask(() => seen.push(lives())));
  for (let n = 0; n < 3; n += 1) { await t.auth.register(form); await turn(); seen.push(`= ${lives()}`); }
  stop(); note(`errors ${os}`, { seen, said: said.slice(from) });
  expect(seen.filter((one) => one.startsWith("= "))).toEqual([account.HANDLE_TAKEN_TEXT, account.HANDLE_TAKEN_TEXT, account.TOO_MANY_TEXT].map((one) => `= ${one}`));
  expect(said.slice(from)).toEqual(os === "ios" ? [account.HANDLE_TAKEN_TEXT, account.HANDLE_TAKEN_TEXT, account.TOO_MANY_TEXT] : []);
});
void DEL;

import {deferred} from "./app";
it("an empty registration refused again while the screen is rebuilt",async()=>{
 const a=await app({signedIn:false});
 const s=await a.start();const route="POST /v1/accounts";
 const form={handle:"someone",declaredAdult:true,acceptedTerms:true};
 a.answers.set(route,()=>no(403,"invitation_required"));
 await a.auth.register(form); await turn();
 expect(s.field("Invitation code")).toBeDefined();
 s.field("Choose a handle")!.props.onChangeText(form.handle);await turn();
 for(const label of ["I confirm that I am 18 or older","I accept the terms of service"]){
 const sw=s.hosts().find(h=>h.props.accessibilityLabel===label && (h.props.onChange||h.props.onValueChange))!;
 if(sw.props.onValueChange) sw.props.onValueChange(true);else sw.props.onChange({nativeEvent:{value:true}});await turn();
 }
 const wait=deferred<Response>();a.answers.set(route,()=>wait.promise);
 await press(s,"Continue"); expect(a.count(route)).toBe(2);
 s.render(null);const next=await a.start();
 try{
 wait.resolve(no(403,"invitation_required"));await turn();await turn();
 expect(a.auth.getView().error).toBe("Enter your invitation code.");
 console.log("empty code after remount",reach(next).lives,said);
 expect(next.text()).toContain("Enter your invitation code.");
 }finally{next.render(null)}
});
it("a waiting screen that loads behind a ringing call keeps the call",async()=>{
 const a=await app();const wait=deferred<Response>();const route="GET /v1/me/profile";const reply=a.answers.get(route)!;
 a.answers.set(route,()=>wait.promise);const s=await a.start();
 try{
 const live=await a.ring();expect(reach(s).buttons).toContain("Decline");
 const id=s.button("Decline")!.id;wait.resolve(await reply());await turn();
 expect(s.button("Decline")!.id).toBe(id);
 await a.giveUp(live);await pass(550);await press(s,"Close");
 await press(s,"Settings");await press(s,"Sign out on this phone");await press(s,"Delete it instead");
 await press(s,"Delete for good");expect(a.count(DEL)).toBe(0);
 await press(s,"Keep my account");expect(reach(s).buttons).toContain("Delete my account");
 }finally{s.render(null)}
});

