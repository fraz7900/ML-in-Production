// Review only (de22ac49): what a profile offers to somebody I have asked, who has asked me, or who is my friend. The real app, the real React.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no, PROFILE } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes("android"));
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const ME = PROFILE.accountId;
const CARD = { accountId: FRIEND, handle: "quiet_owl", languages: ["en"], interests: ["music"] };
const mine = (status = "pending") => makeRequest({ from: ME as never, to: FRIEND as never, status: status as never });
const theirs = () => makeRequest({ from: FRIEND as never, to: ME as never });
const SENT = /You've sent a request|Friend request sent/;
const OFFER = "Send friend request";
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };

/** `list` is what the server says for my requests; a held one when it is a function. */
async function person(list: () => Response | Promise<Response>) {
  const a = await app();
  const now = { list };
  a.good("GET /v1/friendships", { items: [] });
  a.good(`GET /v1/profiles/${FRIEND}`, CARD);
  a.answers.set("GET /v1/friend-requests", () => now.list());
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line) => (line.startsWith("GET /v1/discovery") ? () => jsonResponse({ items: [CARD], nextCursor: null }) : get(line));
  const posts: Held[] = [];
  a.answers.set("POST /v1/friend-requests", () => { const one = deferred<Response>(); posts.push(one); return one.promise; });
  const s = await a.start();
  await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
  const open = async () => {
    const tile = s.hosts().find((h) => typeof h.props.onClick === "function" && s.words(h).includes("quiet_owlYou"))!;
    (tile.props as any).onClick(event); await turn(); await turn();
  };
  return { a, s, posts, now, open, end: () => s.render(null) };
}
const items = (...all: unknown[]) => () => jsonResponse({ items: all });

test("A1 a request that stands: a second visit offers nothing", async () => {
  const q = await person(items());
  try {
    await q.open(); await press(q.s, OFFER);
    q.now.list = items(mine()); q.posts[0]!.resolve(jsonResponse(mine(), 201)); await turn(); await turn();
    expect(q.s.text()).toContain("Friend request sent."); await press(q.s, "Back"); await q.open();
    expect(q.s.button(OFFER)).toBeUndefined(); expect(q.s.button("Ask a question")).toBeUndefined(); expect(q.s.text()).toMatch(SENT);
  } finally { q.end(); }
});
test("A2 second visit while my list is still loading: what is offered, and what does a tap say", async () => {
  const held: Held[] = []; const q = await person(items(mine()));
  try {
    q.now.list = () => { const one = deferred<Response>(); held.push(one); return one.promise; };
    await q.open(); console.log("A2 while loading, offered:", q.s.button(OFFER) !== undefined);
    await press(q.s, OFFER); q.posts[0]!.resolve(no(409, "conflict")); await turn(); await turn();
    console.log("A2 after the tap:", q.s.text());
    expect(q.s.text()).toMatch(SENT); expect(q.s.text()).not.toMatch(/went wrong/);
    held[0]!.resolve(jsonResponse({ items: [mine()] })); await turn(); await turn(); expect(q.s.text()).toMatch(SENT);
  } finally { q.end(); }
});
test("A3 my list cannot be read: what is offered, and what does a tap say", async () => {
  const q = await person(items(mine()));
  try {
    q.now.list = () => Promise.reject(new Error("offline")); await q.open();
    console.log("A3 list failed, offered:", q.s.button(OFFER) !== undefined, "| words:", q.s.text().slice(0, 240));
    await press(q.s, OFFER); q.posts[0]!.resolve(no(409, "conflict")); await turn(); await turn();
    expect(q.s.text()).toMatch(SENT); expect(q.s.button(OFFER)).toBeUndefined();
  } finally { q.end(); }
});
test("A4 this person has asked ME: the server says conflict; the app must not say that I have sent a request", async () => {
  const q = await person(items(theirs()));
  try {
    await q.open(); console.log("A4 offered:", q.s.button(OFFER) !== undefined);
    await press(q.s, OFFER); q.posts[0]!.resolve(no(409, "conflict")); await turn(); await turn();
    console.log("A4 after the tap:", q.s.text()); expect(q.s.text()).not.toMatch(SENT);
  } finally { q.end(); }
});
test("A5 we are friends already: conflict; the app must not say 'You'll be friends when they accept'", async () => {
  const q = await person(items(mine("accepted")));
  try {
    q.a.good("GET /v1/friendships", { items: [{ id: "fshp_" + "S".repeat(22), friend: FRIEND, friendHandle: "quiet_owl", since: "2026-12-25T10:00:00.000Z" }] });
    await q.open(); await press(q.s, OFFER); q.posts[0]!.resolve(no(409, "conflict")); await turn(); await turn();
    console.log("A5 after the tap:", q.s.text()); expect(q.s.text()).not.toMatch(/You'll be friends when/);
  } finally { q.end(); }
});
test("A6 a list asked for before the sending and answered after it does not bring the offer back", async () => {
  const held: Held[] = []; const q = await person(items());
  try {
    q.now.list = () => { const one = deferred<Response>(); held.push(one); return one.promise; };
    await q.open(); await press(q.s, OFFER); q.posts[0]!.resolve(jsonResponse(mine(), 201)); await turn(); await turn();
    held[0]!.resolve(jsonResponse({ items: [] })); await turn(); await turn();
    expect(q.s.button(OFFER)).toBeUndefined(); expect(q.s.text()).toContain("Friend request sent.");
  } finally { q.end(); }
});
test("A7 my list answers 'it stands' while a question is being chosen: no dead state, one sentence", async () => {
  const held: Held[] = []; const q = await person(items(mine()));
  try {
    q.now.list = () => { const one = deferred<Response>(); held.push(one); return one.promise; };
    await q.open(); await press(q.s, "Ask a question");
    held[0]!.resolve(jsonResponse({ items: [mine()] })); await turn(); await turn();
    expect(q.s.button("Send this question")).toBeUndefined(); expect(q.s.text()).toMatch(SENT);
  } finally { q.end(); }
});
test("A8 a sending failed, then the list says a request stands: the sentence is about the request", async () => {
  const q = await person(items());
  try {
    await q.open(); await press(q.s, OFFER); q.posts[0]!.reject(new Error("offline")); await turn(); await turn();
    q.now.list = items(mine()); await q.a.online(); await q.a.front(); await turn();
    console.log("A8:", q.s.text()); expect(q.s.button(OFFER)).toBeUndefined(); expect(q.s.text()).toMatch(SENT); expect(q.s.text()).not.toMatch(/reach|went wrong/);
  } finally { q.end(); }
});
