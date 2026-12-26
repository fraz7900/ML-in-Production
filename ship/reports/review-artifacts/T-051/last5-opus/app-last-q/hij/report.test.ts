// Review only, T-048 A7j: "Report message" in the whole app, drawn by the real React. A finger reaches only what is
// drawn and not hidden, switched on, and not under a screen that covers everything.
import { begin, end, phone2, dice, step, HISTORY, FRIENDS } from "./phone2";
import { makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { incoming, ringing } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, jsonResponse, no, said } from "./app";
import type { Host } from "./mount";

beforeEach(() => { begin(); jest.spyOn(Math, "random").mockImplementation(dice(5)); });
afterEach(end);
const rows: string[] = [];
afterAll(() => console.log(rows.join("\n")));

type Phone = Awaited<ReturnType<typeof phone2>>;
export const M = (n: number) => makeMessage(`m${n}`, `2026-12-24T00:0${n}:00.000Z`, FRIEND);
const REPORTS = "POST /v1/reports";
const WORDS = "What happened? (optional)";

function eyes(t: Phone) {
  const seen = () => {
    const found: { host: Host; hidden: boolean; words: string }[] = [];
    const walk = (host: Host | string, off: boolean): void => {
      if (typeof host === "string") return;
      const styles = [host.props.style].flat(9).filter(Boolean) as { display?: string }[];
      const now = off || styles.some(({ display }) => display === "none");
      found.push({ host, hidden: now, words: t.s.words(host).trim() });
      host.children.forEach((child) => walk(child, now));
    };
    t.s.hosts()[0]!.children.forEach((child) => walk(child, false));
    return found.filter(({ hidden }) => !hidden);
  };
  const buttons = () => seen().filter(({ host }) => typeof (host.props.onClick ?? host.props.onPress) === "function" && host.props.accessibilityState?.disabled !== true);
  const find = (label: string, index = 0) => buttons().filter(({ words }) => words === label || words === label[0]!.toUpperCase() + label)[index];
  const hit = (label: string, index = 0) => {
    const one = find(label, index);
    if (one === undefined) throw new Error(`nothing to tap: ${label} in ${buttons().map(({ words }) => words)}`);
    (one.host.props.onClick ?? one.host.props.onPress)({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
  };
  const tap = async (label: string, index = 0) => { if (label === "Send report") await step(600); hit(label, index); await step(10); if (label === "Block") { await step(600); hit(label, index); await step(10); } }; // A7k: guards and question
  const field = (label: string) => seen().find(({ host }) => host.props.accessibilityLabel === label && typeof host.props.onChangeText === "function")?.host;
  const type = async (label: string, words: string) => { field(label)!.props.onChangeText(words); await step(10); };
  const texts = () => seen().filter(({ host }) => host.type === "#text").map(({ host }) => String(host.props.said)).filter((one) => one !== "");
  const about = () => { const all = texts(); const at = all.indexOf("About this message:"); return at < 0 ? null : all[at + 1]!; };
  const has = (label: string) => find(label) !== undefined;
  return { tap, hit, field, type, texts, about, has, buttons: () => buttons().map(({ words }) => words) };
}
async function chat(messages = [M(1), M(2), M(3)]) {
  const t = await phone2(dice(3)); t.w.messages = messages;
  await t.run(12_000);
  const e = eyes(t);
  await e.tap("calm_fox"); await step(100);
  const reports = () => t.bodies.filter(({ line }) => line === REPORTS).map(({ body }) => body);
  const form = async (n: number) => { const at = e.buttons().filter((one) => one === "Report message").length; expect(at).toBeGreaterThan(n); await e.tap("Report message", n); };
  return { t, e, reports, form };
}

test("T3 the words of the message box are there after Back, and T1a the id is that of the message shown", async () => {
  const { t, e, reports, form } = await chat();
  await e.type("Message", "half a message");
  await form(1);
  expect(e.about()).toBe("hello m2");
  expect(e.field("Message")).toBeUndefined(); expect(e.has("Send")).toBe(false); expect(e.has("Report message")).toBe(false);
  await e.tap("Spam or scam"); await e.tap("Send report"); await step(100);
  expect(reports()[0].messageId).toBe(M(2).id);
  rows.push(`after sending, still at the form: about ${e.about()}; buttons ${e.buttons().join(" | ")}; said ${JSON.stringify(said)}`);
  await e.tap("Back"); expect(e.field("Message")!.props.value).toBe("half a message");
  t.s.render(null);
});

test("T5 after sending: a second tap", async () => {
  for (const [name, start] of [["message", async (c: any) => c.form(0)], ["person", async (c: any) => c.e.tap("Report")]] as const) {
    said.length = 0;
    const c = await chat(); await start(c);
    await c.e.tap("Harassment"); await c.e.type(WORDS, "they were rude"); await c.e.tap("Send report"); await step(100);
    const again = c.e.has("Send report");
    if (again) { await c.e.tap("Send report"); await step(100); }
    rows.push(`after thanks, report about the ${name}: "Send report" can be tapped: ${again}; reports sent: ${JSON.stringify(c.reports().map(({ text, messageId, category }: any) => ({ category, text, messageId })))}; said ${JSON.stringify(said)}`);
    c.t.s.render(null);
  }
});

test("T15 two touches in one tick: two messages, and Send twice", async () => {
  const c = await chat();
  c.e.hit("Report message", 0); c.e.hit("Report message", 2); await step(20);
  const shown = c.e.about();
  await c.e.tap("Hate"); await step(600); c.e.hit("Send report"); c.e.hit("Send report"); await step(100);
  rows.push(`two messages in one tick: shown ${shown}, sent ${c.reports().map((one: any) => one.messageId)}`);
  expect(c.reports()).toHaveLength(1);
  expect([1, 2, 3].find((n) => shown === `hello m${n}`)).toBe([1, 2, 3].find((n) => M(n).id === c.reports()[0].messageId));
  c.t.s.render(null);
});

test("T4 words typed for one message, then another message", async () => {
  const c = await chat(); await c.form(0);
  await c.e.type(WORDS, "words about m1"); await c.e.tap("Harassment");
  await c.e.tap("Back"); await c.form(1);
  rows.push(`words of m1 at m2's form: about ${c.e.about()}, field "${c.e.field(WORDS)!.props.value}", Send can be tapped: ${c.e.has("Send report")}`);
  c.t.s.render(null);
});

test("T7 the report about m1 is on its way, Back, then m2", async () => {
  said.length = 0;
  const c = await chat(); c.t.w.wait.set(REPORTS, 5_000); await c.form(0);
  await c.e.type(WORDS, "words about m1"); await c.e.tap("Harassment"); await c.e.tap("Send report");
  await c.e.tap("Back"); await c.form(1);
  const before = c.e.field(WORDS)!.props.value; await c.e.tap("Hate");
  await step(6_000);
  rows.push(`m1 on its way at m2's form: words "${before}" then "${c.e.field(WORDS)!.props.value}"; texts ${JSON.stringify(c.e.texts().slice(-3))}; said ${JSON.stringify(said)}; sent ${JSON.stringify(c.reports().map((r: any) => r.messageId))}`);
  c.t.s.render(null);
});

test("T6 a report that failed: the words stay; Back gives it to the box; Try again sends the same id", async () => {
  said.length = 0;
  const c = await chat(); c.t.w.special.set(REPORTS, () => no(500, "internal")); await c.form(1);
  await c.e.type(WORDS, "words about m2"); await c.e.tap("Harassment"); await c.e.tap("Send report"); await step(200);
  expect(c.e.field(WORDS)!.props.value).toBe("words about m2");
  rows.push(`failed: ${JSON.stringify(c.e.texts().slice(-3))}; said ${JSON.stringify(said)}`);
  await c.e.tap("Back"); await step(20);
  rows.push(`failed, after Back: ${JSON.stringify(c.e.texts().slice(-4))}`);
  await c.form(2);
  rows.push(`failed, then m3: about ${c.e.about()}, words "${c.e.field(WORDS)!.props.value}"`);
  c.t.w.special.set(REPORTS, () => new Response(null, { status: 204 }));
  await c.e.tap("Try again"); await step(200);
  rows.push(`Try again at m3's form: sent ${c.reports().map((r: any) => r.messageId)}; words now "${c.e.field(WORDS)!.props.value}"; texts ${JSON.stringify(c.e.texts().slice(-3))}`);
  expect(c.reports().at(-1).messageId).toBe(M(2).id);
  c.t.s.render(null);
});

test("T2 the hidden chat: goes on reading, new messages are there after Back, nothing is said", async () => {
  said.length = 0;
  const c = await chat(); await c.form(0);
  c.t.owner.scopes.current()!.bus.publish({ type: "chat.message", message: M(4) } as never); await step(20);
  expect(c.e.texts().join()).not.toContain("hello m4");
  c.t.w.messages = [M(1), M(2), M(3), M(4), M(5)];
  const [before, friends] = [c.t.count(HISTORY), c.t.count(FRIENDS)];
  await c.t.front(); await step(100);
  rows.push(`a return at the form: ${c.t.count(HISTORY) - before} readings of the messages, ${c.t.count(FRIENDS) - friends} of the friends; said ${JSON.stringify(said)}`);
  expect(c.e.about()).toBe("hello m1");
  await c.e.tap("Back"); expect(c.e.texts().join()).toContain("hello m5");
  // A message of one's own that fails while the form is open.
  c.t.w.special.set("POST /v1/friendships", () => no(500, "internal"));
  const line = [...new Set(c.t.all.map((one) => one.line))].join(); void line;
  c.t.s.render(null);
});

test("T8 a call rings over the form and goes again", async () => {
  const c = await chat(); await c.form(1); await c.e.type(WORDS, "half"); await c.e.tap("Hate"); said.length = 0;
  const call = { ...incoming({ now: () => Date.now() } as never), ringExpiresAt: new Date(Date.now() + 50_000).toISOString() };
  c.t.w.special.set(`GET /v1/calls/${call.id}`, () => jsonResponse(call));
  c.t.owner.scopes.current()!.bus.publish(ringing(call as never)); await step(200);
  const during = c.e.buttons();
  c.t.w.special.set(`GET /v1/calls/${call.id}`, () => jsonResponse({ ...call, state: "cancelled" }));
  c.t.owner.scopes.current()!.bus.publish({ type: "call.cancelled", callId: call.id } as never); await step(3_000);
  rows.push(`call over the form: buttons during ${JSON.stringify(during)}; after: about ${c.e.about()}, words "${c.e.field(WORDS)?.props.value}", buttons ${JSON.stringify(c.e.buttons())}`);
  expect(c.e.about()).toBe("hello m2"); expect(c.e.field(WORDS)!.props.value).toBe("half");
  c.t.s.render(null);
});

test("T9 please update, over the form", async () => {
  const c = await chat(); await c.form(1); await c.e.type(WORDS, "half"); await c.e.tap("Hate");
  c.t.w.tooOld = true; c.t.w.special.delete(REPORTS); await c.e.tap("Send report"); await step(300);
  const texts = c.e.texts().slice(-6); const buttons = c.e.buttons();
  rows.push(`too old: texts ${JSON.stringify(texts)}; buttons ${JSON.stringify(buttons)}`);
  if (c.e.has("Not now")) { await c.e.tap("Not now"); await step(50); }
  rows.push(`after Not now: about ${c.e.about()}, words "${c.e.field(WORDS)?.props.value}"`);
  expect(c.e.about()).toBe("hello m2"); expect(c.e.field(WORDS)!.props.value).toBe("half");
  c.t.s.render(null);
});

test("T10 suspended with the form open, and lifted", async () => {
  const c = await chat(); await c.form(1); await c.e.type(WORDS, "half"); await c.e.tap("Hate");
  c.t.w.suspended = true; await c.e.tap("Send report"); await step(500);
  rows.push(`suspended at the form: ${JSON.stringify(c.e.texts().slice(0, 4))}; buttons ${JSON.stringify(c.e.buttons())}`);
  expect(c.e.has("Send report")).toBe(false);
  c.t.w.suspended = false; await c.t.front(); await step(500); await c.t.run(5_000);
  rows.push(`lifted: ${JSON.stringify(c.e.texts().slice(0, 6))}; buttons ${JSON.stringify(c.e.buttons())}`);
  c.t.s.render(null);
});

test("T11 the friend is gone while the form is open", async () => {
  for (const words of ["", "half"]) {
    said.length = 0;
    const c = await chat(); await c.form(1); if (words !== "") await c.e.type(WORDS, words);
    c.t.w.special.set(FRIENDS, () => jsonResponse({ items: [] })); c.t.w.special.set(HISTORY, () => no(404, "not_found"));
    await c.t.front(); await step(200);
    rows.push(`gone, words "${words}": ${JSON.stringify(c.e.texts())}; said ${JSON.stringify(said)}`);
    expect(c.e.about()).toBe("hello m2");
    await c.e.tap("Harassment"); await c.e.tap("Send report"); await step(100);
    expect(c.reports()[0].messageId).toBe(M(2).id);
    const after = JSON.stringify(c.e.texts().slice(-2));
    await c.e.tap("Back"); await step(50);
    rows.push(`gone, sent: ${after}; after Back ${JSON.stringify(c.e.texts().slice(0, 3))}`);
    c.t.s.render(null);
  }
});

test("T12 the own account is deleted on another phone; T14 Block from the form", async () => {
  const c = await chat(); await c.form(1); await c.e.tap("Hate");
  c.t.w.special.set(REPORTS, () => no(401, "unauthorized")); await c.e.tap("Send report"); await step(500);
  rows.push(`401 at the form: ${JSON.stringify(c.e.texts().slice(0, 4))}`);
  expect(c.e.about()).toBeNull(); c.t.s.render(null);
  const d = await chat(); await d.form(1); await d.e.type(WORDS, "half"); await d.e.tap("Block"); await step(200);
  rows.push(`Block from the form: requests ${d.t.count("POST /v1/blocks")}, then ${JSON.stringify(d.e.texts().slice(0, 4))}`);
  expect(d.t.count("POST /v1/blocks")).toBe(1); expect(d.e.about()).toBeNull(); d.t.s.render(null);
});

test("T17 a Block that failed in the chat, then Report message", async () => {
  const c = await chat(); c.t.w.special.set("POST /v1/blocks", () => no(500, "internal"));
  await c.e.tap("Block"); await step(300); const first = c.e.texts().slice(-3);
  await c.form(0); rows.push(`failed Block: ${JSON.stringify(first)}; at the form ${JSON.stringify(c.e.texts().slice(-4))}`);
  c.t.s.render(null);
});

test("T1 random orders: the id sent is always that of the message shown", async () => {
  let sent = 0; let withId = 0; const wrong: string[] = [];
  for (let seed = 1; seed <= 40; seed += 1) {
    const roll = dice(seed * 97); for (let k = 0; k < 3; k += 1) roll();
    const c = await chat(); let extra = 4; const log: string[] = [];
    for (let n = 0; n < 40; n += 1) {
      const p = roll();
      if (c.e.about() === null && p < 0.35) { const all = c.e.buttons().filter((one) => one === "Report message").length; if (all > 0) { const at = Math.floor(roll() * all); await c.e.tap("Report message", at); log.push(`form ${at}`); } }
      else if (p < 0.45 && c.e.has("Back") && c.e.about() !== null) { await c.e.tap("Back"); log.push("Back"); }
      else if (p < 0.5 && c.e.has("Report")) { await c.e.tap("Report"); log.push("Report"); }
      else if (p < 0.6) { if (extra < 10) { const m = makeMessage(`m${extra}`, `2026-12-23T00:0${extra - 1}:00.000Z`, FRIEND); extra += 1; c.t.w.messages = [...c.t.w.messages, m]; c.t.owner.scopes.current()!.bus.publish({ type: "chat.message", message: m } as never); await step(5); log.push("new"); } }
      else if (p < 0.67) { c.t.w.messages = c.t.w.messages.filter(() => roll() < 0.8); await c.t.front(); await step(100); log.push("return"); }
      else if (p < 0.72) c.t.w.wait.set(REPORTS, roll() < 0.5 ? 50 : 2_000);
      else if (p < 0.76) c.t.w.special.set(REPORTS, roll() < 0.6 ? () => new Response(null, { status: 204 }) : () => no(500, "internal"));
      else if (p < 0.84 && c.e.field(WORDS) !== undefined) await c.e.type(WORDS, roll() < 0.3 ? "" : `w${n}`);
      else if (c.e.has("Send report") || c.e.has("Hate")) {
        if (!c.e.has("Send report")) await c.e.tap("Hate");
        if (!c.e.has("Send report")) continue;
        const about = c.e.about(); const before = c.reports().length;
        await c.e.tap("Send report"); await step(1);
        for (const one of c.reports().slice(before)) {
          sent += 1; if (one.messageId !== undefined) withId += 1;
          const want = about === null ? undefined : `msg_${about.replace("hello ", "").padEnd(22, "X")}`;
          if (one.messageId !== want) wrong.push(`seed ${seed}: shown ${about}, sent ${one.messageId}; ${log.slice(-6)}`);
        }
        log.push("Send");
      } else await step(500);
    }
    c.t.s.render(null);
  }
  rows.push(`random orders: ${sent} reports, ${withId} with a message; wrong: ${wrong.length} ${wrong.slice(0, 4).join("\n")}`);
  expect(wrong).toEqual([]); expect(withId).toBeGreaterThan(30);
}, 120_000);
