// Review only (F8b, O): random orders with up to two report forms at once (a call's form over a chat's or a message's),
// and rules that hold on their own, without a comparison: words typed and not sent never go by themselves, and right
// after a real 204 the form that sent the words does not show them.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { PLACES, world, type PlaceName } from "./world";

jest.mock("react", () =>
  (jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim") as { shimmedReact: (real: object) => object }).shimmedReact(jest.requireActual("react")),
);
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const ORDERS = Number(process.env.ORDERS ?? "1500");
const FROM = Number(process.env.FROM ?? "1");
const STEPS = 14;
const UNDER: PlaceName[] = ["chat", "profile", "m1", "m2"];
const TEXTS = ["same", "same", "same ", "other", ""];
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("random orders, two forms", async () => {
  const broken: Record<string, { count: number; seed: number; order: string[] }> = {};
  const out: unknown[] = [];
  let receipts = 0;
  for (let seed = FROM; seed < FROM + ORDERS; seed += 1) {
    const next = random(seed);
    const at = <T>(from: readonly T[], x: number): T => from[Math.floor(x * from.length)]!;
    const t = world();
    const forms: ReturnType<typeof t.form>[] = [];
    const order: string[] = [];
    const steps: unknown[] = [];
    const sender: PlaceName[] = [];
    /** What the person last typed in a form and has not sent since. */
    const typed = new Map<PlaceName, string>();
    const bad = (rule: string) => {
      const old = broken[rule];
      if (old === undefined || old.order.length > order.length) broken[rule] = { count: (old?.count ?? 0) + 1, seed, order: [...order] };
      else old.count += 1;
    };
    for (let i = 0; i < STEPS; i += 1) {
      const a = next(), b = next(), c = next(), d = next();
      const front = forms.at(-1);
      let did = "-";
      let receipt: { name: PlaceName; text: string } | null = null;
      let closedCall: PlaceName | null = null;
      if (front === undefined || (forms.length === 1 && !front.name.startsWith("call") && a > 0.92)) {
        const name = front === undefined ? at(UNDER, b) : "call1";
        const form = t.form(name); form.open(); forms.push(form); did = `open ${name}`;
      } else if (a < 0.28) {
        const words = at(TEXTS, b); front.type(words); typed.set(front.name, words.trim()); did = `type '${words}' in ${front.name}`;
      } else if (a < 0.5) {
        if (front.sendable()) {
          const before = t.replies.length;
          const words = front.words()!.trim();
          front.press("Send report");
          if (t.replies.length > before) { sender[before] = front.name; if (typed.get(front.name) === words) typed.delete(front.name); did = `send ${front.name} '${words}'`; }
        }
      } else if (a < 0.62) {
        did = `leave ${front.name}`;
        if (front.name === "call1" && b < 0.4) { t.closeCall("call1"); closedCall = "call1"; did = "close call1"; }
        front.leave(); forms.pop();
      }
      if (did === "-") {
        const open = t.replies.map((one, index) => ({ one, index })).filter(({ one }) => !one.done);
        if (c < 0.2) { await t.late(); did = "30 s"; }
        else if (c < 0.7 && open.length > 0) {
          const { index } = at(open, d); const how = c < 0.5 ? "ok" : c < 0.6 ? "refused" : "broken";
          await t.answer(index, how); did = `answer ${index} ${how}`;
          if (how === "ok" && sender[index] !== undefined) receipt = { name: sender[index]!, text: t.replies[index]!.body.text ?? "" };
        } else if (c < 0.85 && t.box.getSnapshot().length > 0) {
          const before = t.replies.length;
          void t.box.retry(t.person); await t.flush(); did = "Try again";
          if (t.replies.length > before) sender[before] = sender[t.replies.findIndex(({ body }) => JSON.stringify(body) === JSON.stringify(t.replies[before]!.body))]!;
        } else if (t.box.getSnapshot().length > 0) { t.box.dismiss(t.person); did = "Close in box"; }
      }
      for (const form of forms) if (form.field() === undefined) form.open();
      await t.flush();
      order.push(did);
      if (receipt !== null && receipt.text !== "") {
        receipts += 1;
        if (t.draft(receipt.name).trim() === receipt.text) bad("after a 204 the sending form shows the sent words");
        if (typed.get(receipt.name) === receipt.text) typed.delete(receipt.name); // decided: equal words of that form count as sent
      }
      if (closedCall !== null) typed.delete(closedCall);
      for (const [name, words] of typed) if (words !== "" && t.draft(name).trim() !== words) { bad(`typed and unsent words gone at: ${did.replace(/\d+/, "n").replace(/'.*'/, "")}`); typed.delete(name); }
      steps.push({ did, drafts: Object.fromEntries([...UNDER, "call1" as const].map((n) => [n, t.draft(n).trim()])), person: t.box.draft(t.person).trim(), posts: t.replies.map(({ body }) => body.text ?? ""), box: t.box.getSnapshot().flatMap((p) => p.requests).length, waiting: t.box.getWaitingThanks()?.id ?? 0 });
    }
    for (const form of forms.reverse()) form.leave();
    out.push({ seed, steps });
  }
  void PLACES;
  writeFileSync(path.join(__dirname, `two-${process.env.FAULT ?? "none"}-${FROM}.json`), JSON.stringify(out));
  console.log("TWO", process.env.FAULT ?? "none", FROM, "orders", ORDERS, "receipts", receipts, JSON.stringify(broken, null, 1));
  expect(receipts).toBeGreaterThan(ORDERS / 10);
}, 1_200_000);
