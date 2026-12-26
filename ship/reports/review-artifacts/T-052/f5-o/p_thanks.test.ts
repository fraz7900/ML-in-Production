// Review only (F5, O): the late thanks under a cover, across tabs, with a second report; the Block question; the farewell.
import { action, begin, deferred, ears, end, field, FIRST, jsonResponse, FRIENDSHIP, FRIEND, ME, LIST, live, phoneApp, press, REPORT, request, THANKS, WARNING, type Phone } from "./phone";
import { readFileSync } from "node:fs";
import { DELETE_SENTENCES } from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";

afterEach(() => end());
const ok = () => new Response(null, { status: 204 });
/** Opens the form of message `i`, writes, sends; the answer is held. */
async function sendHeld(q: Phone, i = 0) {
  const post = deferred<Response>();
  q.answers.set(REPORT, () => post.promise);
  await press(q.app, "Report message", i);
  await press(q.app, "Harassment");
  await press(q.app, "Send report");
  return post;
}
const thanksDrawn = (q: Phone) => q.app.text().includes(THANKS);

test.each(["ios", "android"] as const)("T1 thanks that arrives under a question of the whole app (%s)", async (os) => {
  begin(os); const said = ears(); const q = await phoneApp();
  try {
    await q.chat(); const post = await sendHeld(q);
    await press(q.app, "Back"); await press(q.app, "Back"); await press(q.app, "Settings"); await press(q.app, "Sign out on this phone");
    const covered = action(q.app, "Stay signed in") !== undefined;
    post.resolve(ok()); await q.app.pass();
    const under = { reachable: thanksDrawn(q), hiddenLines: live(q.app, true).filter((w) => w === THANKS).length, said: said.times(THANKS) };
    // What Android does: a live line is read when its words change while it can be reached.
    await press(q.app, "Stay signed in");
    const after = { reachable: thanksDrawn(q), said: said.times(THANKS) };
    console.log("T1", os, JSON.stringify({ covered, under, after }));
  } finally { q.app.unmount(); }
});

test("T2 thanks that came beside an open form, which is left by a tab", async () => {
  begin("ios"); const said = ears(); const q = await phoneApp();
  try {
    await q.browse(); await q.visit("quiet_owl");
    const post = deferred<Response>(); q.answers.set(REPORT, () => post.promise);
    await press(q.app, "Report"); await press(q.app, "Harassment"); await press(q.app, "Send report"); await press(q.app, "Back");
    await q.visit("slow_hare"); await press(q.app, "Report");
    post.resolve(ok()); await q.app.pass(); const beside = thanksDrawn(q);
    await press(q.app, "Friends");
    console.log("T2 tab", JSON.stringify({ beside, afterTab: thanksDrawn(q), said: said.times(THANKS) }));
  } finally { q.app.unmount(); }
});

test("T3 the same, left by Back; then a second late report", async () => {
  begin("ios"); const said = ears(); const q = await phoneApp();
  try {
    await q.browse(); await q.visit("quiet_owl");
    let post = deferred<Response>(); q.answers.set(REPORT, () => post.promise);
    await press(q.app, "Report"); await press(q.app, "Harassment"); await press(q.app, "Send report"); await press(q.app, "Back");
    await q.visit("slow_hare"); await press(q.app, "Report");
    post.resolve(ok()); await q.app.pass(); const beside = thanksDrawn(q);
    await press(q.app, "Back"); const one = [thanksDrawn(q), said.times(THANKS)];
    await q.visit("slow_hare"); await press(q.app, "Report"); await press(q.app, "Harassment");
    post = deferred<Response>(); await press(q.app, "Send report"); const during = thanksDrawn(q); await press(q.app, "Back");
    post.resolve(ok()); await q.app.pass(); const two = [thanksDrawn(q), said.times(THANKS)];
    console.log("T3", JSON.stringify({ beside, one, during, two }));
    expect([beside, one, during, two]).toEqual([false, [true, 1], false, [true, 2]]);
  } finally { q.app.unmount(); }
});

test("T4 the advice while and after this message is reported", async () => {
  begin("android"); const q = await phoneApp();
  const advice = async () => { await press(q.app, "Block"); const out = [q.app.text().includes(WARNING), q.app.text().includes(FIRST)]; await press(q.app, "Go back"); return out; };
  try {
    await q.chat();
    const post = await sendHeld(q, 0);
    const while1 = await advice();
    await press(q.app, "Back"); await press(q.app, "Report message", 1);
    const otherMessage = await advice();
    await press(q.app, "Back"); await press(q.app, "Report message", 0);
    const while1again = await advice();
    post.resolve(ok()); await q.app.pass();
    const after1again = await advice();
    q.answers.set(REPORT, ok);
    await press(q.app, "Back"); await press(q.app, "Report message", 2); await press(q.app, "Harassment"); await press(q.app, "Send report");
    const sent = await advice();
    await press(q.app, "Hate"); const otherReason = await advice();
    await press(q.app, "Back"); await press(q.app, "Report message", 2); const reopened = await advice();
    console.log("T4 [warning, advice]", JSON.stringify({ while1, otherMessage, while1again, after1again, sent, otherReason, reopened }));
  } finally { q.app.unmount(); }
});

test.each(["ios", "android"] as const)("T5 the list answers while the Block question is open (%s)", async (os) => {
  begin(os); const said = ears(); const q = await phoneApp(); const list = deferred<Response>();
  try {
    q.answers.set(LIST, () => list.promise);
    await q.browse(); await q.visit(); await press(q.app, "Block");
    const before = live(q.app); const saidBefore = said.all().filter((l) => l.includes("You won't see"));
    list.resolve(jsonResponse({ items: [request(FRIEND, ME, "accepted")] }));
    const frames: string[][] = [];
    for (let k = 0; k < 4; k += 1) { await jest.advanceTimersByTimeAsync(0); frames.push(live(q.app).filter((w) => w === WARNING)); }
    await q.app.pass();
    console.log("T5", os, JSON.stringify({ before, saidBefore, after: live(q.app), said: said.all().filter((l) => l.includes("You won't see")).slice(1) }));
  } finally { q.app.unmount(); }
});

test.each(["ios", "android"] as const)("T6 the sentences of the design, one element each, before and after; what is said aloud (%s)", async (os) => {
  begin(os); const said = ears(); const q = await phoneApp();
  try {
    const design = readFileSync("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-design.md", "utf8").split("## 7.")[1]!.split("## 8.")[0]!;
    const numbered = [...design.matchAll(/^\d\. (.*)$/gm)].map((m) => [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]).join(" "));
    expect(DELETE_SENTENCES.join(" ")).toBe(numbered.join(" "));
    const quoted = [...design.matchAll(/^(Afterwards|In the Block question): "([^"]+)"/gm)].map((m) => m[2]!);
    expect(quoted[1]).toBe(`${WARNING} ${FIRST}`);
    await press(q.app, "Settings"); await press(q.app, "Delete my account");
    const words = q.app.drawn().map((one) => one.words);
    for (const line of DELETE_SENTENCES) expect(words).toContain(line);
    const eraseBy = "2027-01-24T12:00:00.000Z"; q.data("DELETE /v1/account", { eraseBy });
    await press(q.app, "Delete for good");
    const date = new Date(eraseBy).toLocaleDateString(undefined, { dateStyle: "long" });
    const after = quoted[0]!.replace("[date]", date);
    expect(live(q.app).filter((w) => w !== "").join(" ")).toContain(after);
    console.log("T6", os, JSON.stringify({ live: live(q.app), said: said.all().filter((l) => l.includes("deleted")) }));
  } finally { q.app.unmount(); }
});

test("T7 a chat that ends while the Block question is open; a gone profile with a form", async () => {
  begin("ios"); const said = ears(); const q = await phoneApp();
  try {
    await q.chat(); await press(q.app, "Report"); field(q.app).onChangeText!("x"); await q.app.pass(); await press(q.app, "Block");
    const before = q.app.text().includes(WARNING);
    q.data("GET /v1/friendships", { items: [] }); q.answers.set(`GET /v1/friendships/${FRIENDSHIP}/messages`, () => jsonResponse({ error: "not_found" }, 404));
    await q.online(); await q.app.pass(1000);
    console.log("T7", JSON.stringify({ before, after: [q.app.text().includes(WARNING), q.app.text().includes(FIRST)], text: q.app.text().slice(0, 200), said: said.all() }));
  } finally { q.app.unmount(); }
});
