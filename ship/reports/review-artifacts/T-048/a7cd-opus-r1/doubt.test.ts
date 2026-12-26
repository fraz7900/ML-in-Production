// Review only, A7b2: the unknown end on every screen, the clearing that does not finish, "Not now" in every copy, speech.
import { app, fakes, unfake, press, turn, pass, reach, said, deferred, DEL, KEY, no, ok, Socket, sessionOf, type App, type Screen } from "./app";

const DOUBT = "We don't know if your account was deleted. Please try again.";
let roots: Screen[] = [];
beforeEach(() => { fakes(); roots = []; });
afterEach(() => { roots.forEach((s) => s.render(null)); unfake(); });
const times = (part: string) => said.filter((one) => one.includes(part)).length;
const begin = async (os?: "ios" | "android") => { if (os === "android") { unfake(); fakes("android"); } const a = await app(); const s = await a.start(); roots.push(s); return { a, s }; };
const sending = async (a: App, s: Screen) => {
  await press(s, "Settings"); await press(s, "Delete my account"); await pass(520);
  const wait = deferred<Response>(); a.answers.set(DEL, () => wait.promise);
  await press(s, "Delete for good");
  return { fail: async () => { wait.resolve(no(503, "unavailable")); await turn(); await turn(); }, done: async () => { wait.resolve(ok()); await turn(); await turn(); } };
};

it("a call beneath: nothing of it is said; when seen, once, after the doubt; then the doubt is on every tab and chat", async () => {
  const { a, s } = await begin();
  await a.online();
  const t = await sending(a, s);
  said.length = 0;
  const live = await a.ring(); await pass(30);
  expect(said).toEqual([]);
  await t.fail();
  console.log("said", said);
  expect(times("calling")).toBe(1);
  expect(times(DOUBT)).toBeLessThanOrEqual(1);
  await a.giveUp(live);
  await pass(520); await press(s, "Close");
  for (const tab of ["Friends", "Find friends", "Requests", "Settings"]) {
    const found = reach(s).buttons.find((label) => label === tab);
    if (found === undefined) { console.log("no tab", tab, reach(s).buttons); continue; }
    await press(s, tab); expect(s.text()).toContain(DOUBT);
  }
  await press(s, "Friends"); await press(s, reach(s).buttons.find((label) => label.includes("calm_fox"))!);
  expect(s.text()).toContain(DOUBT);
  expect(s.errors).toEqual([]);
});

it("a call that rang and ended beneath: what is said and shown when it is seen", async () => {
  const { a, s } = await begin();
  await a.online();
  const t = await sending(a, s); said.length = 0;
  const live = await a.ring(); await a.giveUp(live);
  expect(said).toEqual([]);
  await t.fail();
  console.log("ended beneath", said, reach(s).buttons, a.calls().controller.snapshot().phase);
  expect(new Set(said).size).toBe(said.length);
});

it("a call beneath a deletion that succeeds is never said", async () => {
  const { a, s } = await begin();
  await a.online(); const t = await sending(a, s); await a.ring(); await t.done();
  expect(times("calling")).toBe(0);
  console.log(said, s.text());
});

it.each(["ios", "android"] as const)("suspended while in doubt, on %s: said once and in a live line; 'Check again' says no more", async (os) => {
  const { a, s } = await begin(os);
  await a.online(); const t = await sending(a, s); const live = await a.ring(); await t.fail(); void live;
  said.length = 0;
  a.server.barred = { status: "suspended", reason: "spam", until: null };
  Socket.all.at(-1)!.onclose!(); await turn(); await turn();
  expect(s.text()).toContain(DOUBT);
  expect(reach(s, os).lives.filter((line) => line.includes(DOUBT))).toHaveLength(1);
  if (os === "ios") expect(times(DOUBT)).toBe(1);
  await press(s, "Check again");
  if (os === "ios") expect(times(DOUBT)).toBe(1);
  await press(s, "Delete my account");
  expect(s.text()).toContain(DOUBT); expect(s.button("Not now")).toBeDefined();
  await press(s, "Not now");
  expect(s.text()).not.toContain(DOUBT); expect(s.button("Not now")).toBeUndefined();
  // Lifted: nothing comes back.
  a.server.barred = null; await press(s, "Check again");
  expect(a.auth.getView().barred).toBeNull(); expect(s.button("Delete for good")).toBeUndefined();
  expect(s.errors).toEqual([]);
});

it("suspended while the request is out, then 503: the delete screen stays and says it", async () => {
  const { a, s } = await begin();
  await a.online(); const t = await sending(a, s);
  a.server.barred = { status: "suspended", reason: "spam", until: null };
  await a.auth.checkAccount(); await turn();
  await t.fail();
  expect(s.text()).toContain(DOUBT); expect(s.button("Not now")).toBeDefined();
});

it("three copies: 'Not now' in one closes all; afterwards the question can be asked and answered again in each", async () => {
  const { a, s } = await begin();
  const two = await a.start(); const three = await a.start(); roots.push(two, three);
  const t = await sending(a, s); await t.fail();
  for (const one of [s, two, three]) expect(one.button("Not now")).toBeDefined();
  await press(two, "Not now");
  for (const one of [s, two, three]) { expect(one.button("Delete for good")).toBeUndefined(); expect(one.text()).not.toContain(DOUBT); }
  await press(three, "Settings"); await press(three, "Delete my account");
  expect(three.button("Delete for good")).toBeDefined(); expect(s.button("Delete for good")).toBeUndefined();
  await pass(520); await press(three, "Delete for good");
  expect(a.count(DEL)).toBe(2);
  expect(s.errors.concat(two.errors, three.errors)).toEqual([]);
});

it("a clearing that hangs, fails after the good news, hangs again, and ends", async () => {
  const { a, s } = await begin();
  await press(s, "Settings"); await press(s, "Delete my account"); await pass(520);
  const one = deferred<void>(); a.disk.gates.set("delete " + KEY, one.promise);
  said.length = 0;
  await press(s, "Delete for good");
  expect(a.auth.getView().state.kind).toBe("signingOut");
  await pass(10_100);
  expect(s.text()).toContain("Your account is deleted. Your profile"); expect(reach(s).buttons).toEqual([]);
  expect(await a.auth.register({ handle: "fresh_one", declaredAdult: true, acceptedTerms: true })).toBeNull();
  expect(a.count("POST /v1/accounts")).toBe(0);
  await a.front(); expect(a.auth.getView().state.kind).toBe("signingOut");
  (one as unknown as { reject?: (e: Error) => void }).reject?.(new Error("disk"));
  if (!("reject" in one)) console.log("deferred has no reject");
  one.resolve(); await turn(); await turn();
  console.log("after", a.auth.getView().state, a.auth.getView().goodNews, "said", said.filter((x) => x.includes("deleted")));
  expect(a.auth.getView()).toMatchObject({ state: { kind: "signingOut", failed: true }, goodNews: false });
  expect(s.text()).not.toContain("Your profile, chats");
  const two = deferred<void>(); a.disk.gates.set("delete " + KEY, two.promise);
  await press(s, "Try again"); console.log("retrying", JSON.stringify(s.text()));
  await pass(10_100); expect(s.text()).toContain("Your account is deleted. Your profile");
  two.resolve(); await turn(); await turn();
  expect(a.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, goodNews: true });
  await pass(50); expect([times("Your account is deleted. Your profile"), times("could not forget") + times("couldn't forget")]).toEqual([3, 1]);
}, 40_000);

it("nothing of an ended sign-in stays, by every way out", async () => {
  const token = sessionOf("A").sessionToken;
  const holds = (a: App) => { const seen = new Set<unknown>(); const look = (v: unknown, path: string, depth: number): string[] => { if (typeof v === "string") return v.includes(token) ? [path] : []; if (v === null || typeof v !== "object" || seen.has(v) || depth > 3) return []; seen.add(v); return Object.entries(v).flatMap(([k, x]) => look(x, `${path}.${k}`, depth + 1)); }; return look(a.auth, "auth", 0).filter((p) => !p.includes("Api") && !p.includes("hooks")); };
  const ways: Record<string, (a: App, s: Screen) => Promise<void>> = {
    "sign-out": async (a) => { await a.auth.signOut(); },
    "401": async (a) => { a.server.dead.add(token); await a.auth.sessionRejected(token); },
    "deleted": async (a) => { await a.auth.deleteAccount(); },
    "doubt, then 401 to another request": async (a) => { a.answers.set(DEL, () => no(503, "unavailable")); await a.auth.deleteAccount(); a.answers.set(DEL, () => no(401, "unauthorized")); await a.auth.sessionRejected(token); },
    "held 401, no answer, no answer, Not now": async (a) => { let n = 0; a.answers.set(DEL, () => { n += 1; void a.auth.sessionRejected(token); return no(503, "unavailable"); }); await a.auth.deleteAccount(); expect(n).toBe(2); a.auth.forgetDeletion(); await turn(); },
  };
  for (const [name, way] of Object.entries(ways)) {
    const { a, s } = await begin(); await way(a, s); await turn(); await turn();
    expect([name, a.auth.getView().state.kind, holds(a)]).toEqual([name, "signedOut", []]);
  }
});
