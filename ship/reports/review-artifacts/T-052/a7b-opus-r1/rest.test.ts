// Review only, both slices: with the real React, every screen drawn, drawn again and taken away; nothing may throw.
import { app, fakes, unfake, press, turn, pass, reach, no, jsonResponse, KEY, INSTALL_ID, FRIEND, sessionOf, type Screen } from "./app";
import { FRIENDSHIP, makeMessage, makeRequest } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";

const slice = process.env.SLICE;
const only = (wanted: string) => (slice === wanted ? it : it.skip);
let roots: Screen[] = [];
beforeEach(() => { fakes(); roots = []; });
afterEach(() => { roots.forEach((s) => s.render(null)); expect(roots.flatMap((s) => s.errors)).toEqual([]); unfake(); });

it("a walk through every tab, a chat, its report form, a call with its report form, a return and the way out", async () => {
  const a = await app();
  a.good(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  a.good("GET /v1/friend-requests", { items: [makeRequest()] });
  const s = await a.start(); roots.push(s);
  await a.online();
  for (const tab of ["Find friends", "Requests", "Settings", "Friends"]) { await press(s, tab); await a.front(); expect(s.text().length).toBeGreaterThan(0); expect(s.errors).toEqual([]); }
  await press(s, "calm_fox"); expect(s.text()).toContain("hello abc");
  await press(s, "Report"); await a.front(); expect(s.errors).toEqual([]);
  const live = await a.ring(); expect(reach(s).buttons).toContain("Decline");
  await pass(520); await a.giveUp(live); await pass(520);
  await press(s, "Close"); expect(s.text()).toContain("hello abc");
  await press(s, "Back"); expect(s.errors).toEqual([]);
  await a.auth.signOut(); await turn(); await turn();
  expect(a.auth.getView().state.kind).toBe("signedOut");
  expect(s.text()).toContain("Welcome to Yaarian");
});

only("a7b1")("requests: a return takes the one away that is gone; a failed one takes nothing; the older answer does not win", async () => {
  const LINE = "GET /v1/friend-requests";
  const a = await app(); a.good(LINE, { items: [makeRequest()] });
  const s = await a.start(); roots.push(s); await a.online(); await press(s, "Requests");
  expect(s.button("Decline")).toBeDefined();
  a.answers.set(LINE, () => no(503, "unavailable")); await a.front(); expect(s.button("Decline")).toBeDefined();
  let old!: () => void;
  a.answers.set(LINE, () => new Promise((done) => { old = () => done(jsonResponse({ items: [makeRequest()] })); })); await a.front();
  a.good(LINE, { items: [] }); await a.front(); expect(s.button("Decline")).toBeUndefined();
  old(); await turn(); await turn(); expect(s.button("Decline")).toBeUndefined();
});

only("a7b2")("give up: refused in the half second, taken after it", async () => {
  const disk = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const bad = Promise.reject(new Error("locked")); bad.catch(() => undefined); disk.gates.set("get " + KEY, bad);
  const a = await app({ storage: disk }); const s = await a.start(); roots.push(s);
  await press(s, "Make a new account");
  await press(s, "Give up this account"); expect(a.auth.getView().state.kind).toBe("storageError");
  await pass(520); await press(s, "Give up this account"); await turn();
  expect(a.auth.getView().state.kind).toBe("signedOut");
});

only("a7b2")("441: an empty code, and the form built anew; a refused code stays unsaid there", async () => {
  const a = await app({ signedIn: false }); const s = await a.start(); roots.push(s);
  a.answers.set("POST /v1/accounts", () => no(403, "invitation_required"));
  const form = { handle: "fresh_one", declaredAdult: true, acceptedTerms: true };
  await a.auth.register(form as never); await a.auth.register(form as never); await turn();
  const two = await a.start(); roots.push(two);
  expect(two.text()).toContain("Enter your invitation code.");
  await a.auth.register(form as never, undefined, "ABCDEFGHJKMNPQRS"); await turn();
  const three = await a.start(); roots.push(three);
  expect(a.auth.getView().error).toContain("This code doesn't work");
  expect(three.text()).not.toContain("This code doesn't work");
});
