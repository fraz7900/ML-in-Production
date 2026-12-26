// Review only, A7k: Block asks once, in the whole app with the real React, in virtual time.
import { begin, end, step, FRIENDS } from "../hij/phone2";
import { FRIEND, back, jsonResponse, no, said } from "../hij/app";
import { incoming, ringing } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { BLOCKS, REPORTS, WORDS, chat } from "./eyes";

beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.5); said.length = 0; });
afterEach(end);
const Q = "Block calm_fox?";
const places: [string, (c: Awaited<ReturnType<typeof chat>>) => Promise<void>][] = [
  ["the chat", async () => undefined],
  ["the person's form", async (c) => { await c.e.tap("Report"); await step(600); }],
  ["the message's form", async (c) => { await c.e.tap("Report message", 1); await step(600); }],
];
describe.each(places)("%s", (_name, open) => {
  test("one tap asks; the red one after half a second sends one block about this person", async () => {
    const c = await chat(); await open(c);
    await c.e.tap("Block"); expect(c.blocks()).toEqual([]); expect(c.e.text()).toContain(Q);
    await step(600); await c.e.tap("Block"); await step(300);
    expect(c.blocks()).toEqual([{ accountId: FRIEND }]); expect(c.e.text()).not.toContain(Q); c.done();
  });
  test("a double tap on Block, and five quick taps, send nothing", async () => {
    const c = await chat(); await open(c);
    for (let n = 0; n < 5; n += 1) { if (c.e.has("Block")) c.e.hit("Block"); await step(60); }
    expect(c.blocks()).toEqual([]); c.done();
  });
  test("a double tap on the red button sends one", async () => {
    const c = await chat(); await open(c); c.t.w.wait.set(BLOCKS, 2_000);
    await c.e.tap("Block"); await step(600); c.e.hit("Block"); await step(60); if (c.e.has("Block")) c.e.hit("Block");
    await step(100); const open2 = c.e.text().includes(Q); await step(3_000);
    console.log(`${_name}: after a double tap on red: question open again ${open2}; blocks ${c.blocks().length}; then: ${c.e.text().slice(0, 90)}`);
    expect(c.blocks()).toHaveLength(1); c.done();
  });
  test("both taps in one tick on the red button send one", async () => {
    const c = await chat(); await open(c);
    await c.e.tap("Block"); await step(600); c.e.hit("Block"); c.e.hit("Block"); await step(300);
    expect(c.blocks()).toHaveLength(1); c.done();
  });
  test("a failed block is said", async () => {
    const c = await chat(); await open(c); c.t.w.special.set(BLOCKS, () => no(500, "internal"));
    await c.e.tap("Block"); await step(600); await c.e.tap("Block"); await step(300);
    console.log(`${_name}: failed: ${c.e.text().slice(-160)}; said ${JSON.stringify(said)}`);
    expect(c.blocks()).toHaveLength(1); expect(c.e.text()).toMatch(/block/i); expect(said.length).toBeGreaterThan(0); c.done();
  });
  test("a failed block after a double tap that opened the question again: it is said where the person looks", async () => {
    const c = await chat(); await open(c); c.t.w.special.set(BLOCKS, () => no(500, "internal")); c.t.w.wait.set(BLOCKS, 2_000);
    await c.e.tap("Block"); await step(600); c.e.hit("Block"); await step(60); c.e.hit("Block"); await step(3_000);
    const during = c.e.text(); if (c.e.has("Go back")) await c.e.tap("Go back"); const after = c.e.text();
    console.log(`${_name}: failure under the question: ${during.slice(-150)} || after Go back: ${after.slice(-120)}`);
    expect(after).toMatch(/could|couldn|not|again/i); c.done();
  });
  test("Android's back closes the question and nothing else", async () => {
    const c = await chat(); await open(c); await c.e.type(c.e.field("Message") === undefined ? WORDS : "Message", "half");
    await c.e.tap("Block"); expect(back.length).toBeGreaterThan(0); const taken = back.at(-1)!(); await step(20);
    expect(taken).toBe(true); expect(c.e.text()).not.toContain(Q); expect(c.e.has("Block")).toBe(true); expect(c.blocks()).toEqual([]);
    expect(c.e.field(c.e.field("Message") === undefined ? WORDS : "Message")!.props.value).toBe("half"); c.done();
  });
  test("the question is told to a screen reader when it comes", async () => {
    const c = await chat(); await open(c); said.length = 0;
    await c.e.tap("Block"); await step(1_000); console.log(`${_name}: the question said: ${JSON.stringify(said)}`);
    expect(said.join()).toContain("undo"); c.done();
  });
  test("a call rings over the question and goes: what is there, and the next tap at the place of the red button", async () => {
    const c = await chat(); await open(c); await c.e.tap("Block"); await step(2_000);
    const call = { ...incoming({ now: () => Date.now() } as never), ringExpiresAt: new Date(Date.now() + 50_000).toISOString() };
    c.t.w.special.set(`GET /v1/calls/${call.id}`, () => jsonResponse(call));
    c.t.owner.scopes.current()!.bus.publish(ringing(call as never)); await step(300);
    c.t.w.special.set(`GET /v1/calls/${call.id}`, () => jsonResponse({ ...call, state: "cancelled" }));
    c.t.owner.scopes.current()!.bus.publish({ type: "call.cancelled", callId: call.id } as never);
    let waited = 0; while (!c.e.buttons().includes("Go back") && waited < 5_000) { await step(20); waited += 20; }
    await step(20); const asks = c.e.text().includes(Q); if (asks) await c.e.tap("Block");
    console.log(`${_name}: after a ring: question ${asks}; block at a tap at once: ${c.blocks().length}; buttons ${c.e.buttons()}`);
    c.done();
  });
  test("the person goes while the question is open", async () => {
    const c = await chat(); await open(c); await c.e.tap("Block"); await step(600);
    c.t.w.special.set(FRIENDS, () => jsonResponse({ items: [] })); await c.t.front(); await step(500);
    console.log(`${_name}: gone: ${c.e.text().slice(0, 200)}`); expect(c.e.text()).not.toContain("calm_fox"); c.done();
  });
});
void REPORTS;
