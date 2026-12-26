// Review only (de22ac49): is "Your changes are not saved." asked exactly when something is unsaved? The real app, the real React.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, no, PROFILE, back, pressBack } from "../a10/app";
beforeEach(() => fakes("android"));
afterEach(() => unfake());
const ASKED = "Your changes are not saved.";
async function form() {
  const a = await app(); const s = await a.start(); await a.online();
  const edit = async () => { await press(s, "Settings"); await press(s, "Edit your profile"); expect(s.text()).toContain("Edit your profile"); };
  const type = (text: string) => (s.field("About you")!.props as any).onChangeText(text);
  await edit();
  return { a, s, edit, type, asked: () => s.text().includes(ASKED), end: () => s.render(null) };
}
test("U1 nothing changed: a tab leaves at once", async () => {
  const q = await form(); try { await press(q.s, "Friends"); expect(q.asked()).toBe(false); expect(q.s.field("About you")).toBeUndefined(); } finally { q.end(); }
});
test("U2 typed and tab in one turn: asked", async () => {
  const q = await form(); try { q.type("A"); q.s.tap("Friends"); await turn(); expect(q.asked()).toBe(true); } finally { q.end(); }
});
test("U3 typed and taken back, tab in the same turn: not asked", async () => {
  const q = await form(); try { q.type("A"); await turn(); q.type(""); q.s.tap("Friends"); await turn(); expect(q.asked()).toBe(false); } finally { q.end(); }
});
test("U4 the app is drawn again just before (an event), then typed and tab in one turn: asked", async () => {
  const q = await form(); try { await q.a.front(); q.type("A"); q.s.tap("Friends"); await turn(); expect(q.asked()).toBe(true); } finally { q.end(); }
});
test("U5 typed, drawn, the app is drawn again several times, tab later: asked", async () => {
  const q = await form(); try { q.type("A"); await turn(); await q.a.front(); await q.a.front(); await press(q.s, "Friends"); expect(q.asked()).toBe(true); } finally { q.end(); }
});
test("U6 a chip and a tab in one turn: asked", async () => {
  const q = await form(); try { q.s.tap("Music"); q.s.tap("Friends"); await turn(); expect(q.asked()).toBe(true); } finally { q.end(); }
});
test("U7 a saving that failed: still asked; a good one: not", async () => {
  const q = await form(); const get = q.a.answers.get.bind(q.a.answers); let good = false;
  q.a.answers.get = (line) => /^(PUT|PATCH|POST) \/v1\/me\/profile/.test(line) ? () => (good ? jsonResponse({ ...PROFILE, bio: "Hello there" }) : no(500, "internal")) : get(line);
  try {
    q.type("Hello there"); await turn(); await press(q.s, "Save profile"); await press(q.s, "Friends"); expect(q.asked()).toBe(true);
    await press(q.s, "Keep editing"); good = true; await press(q.s, "Save profile");
    if (q.s.field("About you") !== undefined) await press(q.s, "Friends");
    expect(q.asked()).toBe(false);
  } finally { q.end(); }
});
test("U8 leave, second visit: not asked untouched, asked after typing", async () => {
  const q = await form();
  try {
    q.type("A"); await turn(); await press(q.s, "Friends"); expect(q.asked()).toBe(true);
    await new Promise((r) => setTimeout(r, 560)); await press(q.s, "Leave"); expect(q.s.field("About you")).toBeUndefined();
    await q.edit(); await press(q.s, "Friends"); expect(q.asked()).toBe(false);
    await q.edit(); q.type("B"); q.s.tap("Friends"); await turn(); expect(q.asked()).toBe(true);
  } finally { q.end(); }
});
test("U9 the phone's back: asks when changed, back again keeps the form, back a third time asks again; unchanged goes back", async () => {
  const q = await form();
  try {
    q.type("A"); expect(await pressBack()).toBe(true); await turn(); expect(q.asked()).toBe(true);
    expect(await pressBack()).toBe(true); await turn(); expect(q.asked()).toBe(false); expect(q.s.field("About you")).toBeDefined();
    expect(await pressBack()).toBe(true); await turn(); expect(q.asked()).toBe(true); console.log("listeners", back.length);
    await pressBack(); await turn(); q.type(""); await turn(); await pressBack(); await turn(); expect(q.s.field("About you")).toBeUndefined();
  } finally { q.end(); }
});
test("U10 the phone's back while saving: nothing happens, the form stays", async () => {
  const q = await form(); const held = deferred<Response>(); const get = q.a.answers.get.bind(q.a.answers);
  q.a.answers.get = (line) => /^(PUT|PATCH|POST) \/v1\/me\/profile/.test(line) ? () => held.promise : get(line);
  try { q.type("Hello there"); await turn(); await press(q.s, "Save profile"); expect(await pressBack()).toBe(true); expect(q.asked()).toBe(false); expect(q.s.field("About you")).toBeDefined(); } finally { q.end(); }
});
