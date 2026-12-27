// Review only (F9, O): the real profile screen over the real store. Two profiles of one person, answers in any order.
import { mount } from "../../projects/yaarian/apps/mobile/test-support/realApp/mount"; // first: one React for all
import * as React from "react";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { ProfileScreen } from "../../projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { SafetyOutbox } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { FRIEND, ME, makeRequest } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { deferred } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";

const card = { accountId: FRIEND, handle: "calm_fox", languages: ["en"], interests: ["music"] };
const OFFER = "Send friend request";
const NEUTRAL = "You're already connected";
const FAILURE = "Something went wrong. Please try again.";
const SENT = "You've sent a request.";
const incoming = makeRequest({ from: FRIEND, to: ME, status: "pending" });
const theirs = { ...incoming, status: "accepted" as const };
const outgoing = makeRequest({ from: ME, to: FRIEND, status: "pending" });
const mine = { ...outgoing, status: "accepted" as const };
type List = { items: unknown[] };

const open: ReturnType<typeof mount>[] = [];
beforeAll(() => jest.useFakeTimers());
afterEach(() => { for (const app of open.splice(0)) app.unmount(); });
afterAll(() => jest.useRealTimers());

function world() {
  const lists: ReturnType<typeof deferred<List>>[] = [];
  const posts: ReturnType<typeof deferred<unknown>>[] = [];
  const reports: ReturnType<typeof deferred<void>>[] = [];
  const api = {
    getProfile: async () => card,
    listFriendRequests: () => { const one = deferred<List>(); lists.push(one); return one.promise; },
    sendFriendRequest: () => { const one = deferred<unknown>(); posts.push(one); return one.promise; },
    report: () => { const one = deferred<void>(); reports.push(one); return one.promise; },
    block: async () => { throw new Error("down"); },
  };
  const box = new SafetyOutbox(api as never, new EventBus());
  const profile = async () => {
    let bump = () => undefined as void;
    function Host() {
      const [n, set] = React.useState(0);
      bump = () => set((x) => x + 1);
      return React.createElement(ProfileScreen, { api, profile: card, own: card, onBack: () => undefined, resyncs: n, outbox: box } as never);
    }
    const app = mount(React.createElement(Host));
    open.push(app);
    await app.pass(50);
    const button = (label: string) => app.drawn().find(({ props, words }) => typeof props.onPress === "function" && ((props as { label?: string }).label ?? words) === label);
    return {
      app,
      offered: () => button(OFFER) !== undefined,
      says: (text: string) => app.text().includes(text),
      refresh: async () => { bump(); await app.pass(50); return lists.length - 1; },
      press: async (label: string) => { const one = button(label); if (one === undefined) throw new Error(`no ${label}`); (one.props as unknown as { onPress: () => void }).onPress(); await app.pass(700); },
    };
  };
  const list = async (i: number, ...items: unknown[]) => { lists[i]!.resolve({ items }); for (const app of open) await app.pass(50); };
  const post = async (i: number, how: "ok" | "down" | "conflict") => {
    if (how === "ok") posts[i]!.resolve(outgoing); else posts[i]!.reject(how === "down" ? new Error("down") : new ApiError("conflict", 409));
    for (const app of open) await app.pass(50);
  };
  return { profile, list, post, lists, posts, reports };
}
const state = (p: Awaited<ReturnType<ReturnType<typeof world>["profile"]>>) => ({ offered: p.offered(), neutral: p.says(NEUTRAL), failure: p.says(FAILURE), sent: p.says(SENT) });

test.each([["theirs", theirs], ["mine", mine]] as const)("P1 %s: friendship said, then ended: line goes, offer back; made again: line back", async (_n, accepted) => {
  const t = world(); const a = await t.profile();
  await t.list(0, accepted);
  expect(state(a)).toEqual({ offered: false, neutral: true, failure: false, sent: false });
  await t.list(await a.refresh());
  expect(state(a)).toEqual({ offered: true, neutral: false, failure: false, sent: false });
  await t.list(await a.refresh(), accepted);
  expect(state(a)).toEqual({ offered: false, neutral: true, failure: false, sent: false });
});

test("P2: refused hello: the neutral line stays at the next lists, a friendship in between does not take it", async () => {
  const t = world(); const a = await t.profile();
  await t.list(0);
  await a.press(OFFER); await t.post(0, "conflict");
  await t.list(1); // the check after the refusal: nothing found
  expect(a.says(NEUTRAL)).toBe(true);
  await t.list(await a.refresh());
  expect(state(a)).toMatchObject({ offered: true, neutral: true });
  await t.list(await a.refresh(), theirs);
  expect(state(a)).toMatchObject({ offered: false, neutral: true });
  await t.list(await a.refresh());
  console.log("P2 after the friendship ended", JSON.stringify(state(a)));
});

test("P3: failed hello, then friends: neutral line; then ended: neither line, offer back", async () => {
  const t = world(); const a = await t.profile();
  await t.list(0);
  await a.press(OFFER); await t.post(0, "down");
  expect(state(a)).toMatchObject({ offered: true, failure: true });
  await t.list(await a.refresh(), mine);
  expect(state(a)).toEqual({ offered: false, neutral: true, failure: false, sent: false });
  await t.list(await a.refresh());
  expect(state(a)).toEqual({ offered: true, neutral: false, failure: false, sent: false });
});

test("P4: the failure of a report and of a Block stay beside the friendship's line", async () => {
  const t = world(); const a = await t.profile();
  await t.list(0);
  await a.press("Report"); await a.press("Harassment"); await a.press("Send report");
  expect(t.reports).toHaveLength(1);
  t.reports[0]!.reject(new Error("down")); await a.app.pass(50);
  expect(a.says(FAILURE)).toBe(true);
  await t.list(await a.refresh(), theirs);
  expect(state(a)).toMatchObject({ neutral: true, failure: true });
  await t.list(await a.refresh());
  expect(state(a)).toMatchObject({ offered: true, neutral: false, failure: true });
});

test.each([["pending", outgoing], ["accepted", theirs]] as const)("P5 %s: confirmation by B, then A's older empty list: B's word stands; A's newer one undoes it", async (_n, found) => {
  const t = world(); const a = await t.profile(); const b = await t.profile(); // reads 0 (A), 1 (B)
  await t.list(1, found);
  await t.list(0);
  expect([a.offered(), b.offered()]).toEqual([false, false]);
  await t.list(await a.refresh());
  expect(a.offered()).toBe(true);
});

test.each([["pending", outgoing], ["accepted", theirs]] as const)("P6 %s: A's older list brings the confirmation late, B's newer empty one comes after it", async (_n, found) => {
  const t = world(); const a = await t.profile(); const b = await t.profile();
  await t.list(0, found);
  await t.list(1);
  expect(b.offered()).toBe(true);
  console.log("P6", _n, "A, whose own list said it", JSON.stringify(state(a)));
});

test.each([["pending", outgoing], ["accepted", theirs]] as const)("P7 %s: B's newer empty list comes FIRST, then A's older confirmation (measured)", async (_n, found) => {
  const t = world(); const a = await t.profile(); const b = await t.profile();
  await t.list(1);
  expect(b.offered()).toBe(true);
  await t.list(0, found);
  console.log("P7", _n, JSON.stringify({ a: state(a), b: state(b) }));
});

test("P8: A says a failed hello, B learns that they are friends (measured)", async () => {
  const t = world(); const a = await t.profile();
  await t.list(0);
  await a.press(OFFER); await t.post(0, "down");
  const b = await t.profile();
  await t.list(1, theirs);
  console.log("P8", JSON.stringify({ a: state(a), b: state(b) }));
  await t.list(await a.refresh(), theirs);
  expect(state(a)).toMatchObject({ offered: false, neutral: true, failure: false });
});

test("P9: the pending request found after a refusal is numbered: an older empty list of another profile does not undo it", async () => {
  const t = world(); const a = await t.profile(); const b = await t.profile();
  await t.list(1);
  await b.press(OFFER); await t.post(0, "conflict"); // read 2
  const late = await a.refresh(); // read 3 of A, asked for after the check
  await t.list(2, outgoing);
  await t.list(late);
  console.log("P9 newer empty", JSON.stringify({ a: state(a), b: state(b) }));
  expect(a.offered()).toBe(true); // newer than the check: it says the truth
});

test("P10: refusal, A's list asked before the check but after the refusal does not undo what the check found", async () => {
  const t = world(); const a = await t.profile(); const b = await t.profile();
  await t.list(0); await t.list(1);
  await b.press(OFFER); await t.post(0, "conflict"); // check = 2
  const newer = await b.refresh(); // 3, B again: overtakes 2 for B
  const older = 2;
  await t.list(newer, outgoing);
  await t.list(older);
  expect([a.offered(), b.offered()]).toEqual([false, false]);
});

test("P11: a hello that goes out and is accepted by the server while a list is out: that list does not undo it", async () => {
  const t = world(); const a = await t.profile(); const b = await t.profile();
  await t.list(1);
  await b.press(OFFER);
  const during = await a.refresh();
  await t.post(0, "ok");
  await t.list(during);
  expect([a.offered(), b.offered()]).toEqual([false, false]);
  await t.list(await a.refresh());
  expect(a.offered()).toBe(true);
});
