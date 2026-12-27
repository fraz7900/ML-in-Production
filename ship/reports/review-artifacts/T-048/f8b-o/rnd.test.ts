// Review only (F8, O): the same random orders on both versions; each step's state goes to a file, compare.mjs looks for the first difference.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { PLACES, world, type PlaceName } from "./world";

jest.mock("react", () =>
  (jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim") as { shimmedReact: (real: object) => object }).shimmedReact(jest.requireActual("react")),
);
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const ORDERS = Number(process.env.ORDERS ?? "4000");
const FROM = Number(process.env.FROM ?? "1");
const STEPS = 12;
const NAMES = Object.keys(PLACES) as PlaceName[];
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

test("random orders", async () => {
  const out: unknown[] = [];
  for (let seed = FROM; seed < FROM + ORDERS; seed += 1) {
    const next = random(seed);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
    const t = world();
    let form: ReturnType<typeof t.form> | null = null;
    const steps: unknown[] = [];
    for (let i = 0; i < STEPS; i += 1) {
      const a = next(), b = next(), c = next(); // always the same number of draws, so that both versions get the same orders
      const at = <T>(from: readonly T[], x: number): T => from[Math.floor(x * from.length)]!;
      let did = "-";
      if (form === null) {
        if (a < 0.6) { form = t.form(at(NAMES, b)); form.open(); did = `open ${form.name}`; }
      } else if (a < 0.25) { const words = at(TEXTS, b); form.type(words); did = `type '${words}' in ${form.name}`; }
      else if (a < 0.5) { if (form.sendable()) { form.press("Send report"); did = `send ${form.name} '${t.replies.at(-1)!.body.text ?? ""}'`; } }
      else if (a < 0.6) { did = `leave ${form.name}`; if (form.name.startsWith("call") && b < 0.5) { t.closeCall(form.name as "call1"); did = `close ${form.name}`; } form.leave(); form = null; }
      if (did === "-") {
        const open = t.replies.map((one, index) => ({ one, index })).filter(({ one }) => !one.done);
        if (c < 0.2) { await t.late(); did = "30 s"; }
        else if (c < 0.7 && open.length > 0) { const { index } = at(open, b); const how = c < 0.5 ? "ok" : c < 0.6 ? "refused" : "broken"; await t.answer(index, how); did = `answer ${index} ${how}`; }
        else if (c < 0.85 && t.box.getSnapshot().length > 0) { void t.box.retry(t.person); await t.flush(); did = "Try again"; }
        else if (t.box.getSnapshot().length > 0) { t.box.dismiss(t.person); did = "Close in box"; }
      }
      if (form !== null && form.field() === undefined) form.open(); // it closed itself after its thanks: "Report" again
      await t.flush();
      steps.push({
        did,
        drafts: Object.fromEntries([...NAMES.filter((n) => n !== "call2").map((n) => [n, t.draft(n).trim()]), ["person", t.box.draft(t.person).trim()]]),
        form: form === null ? null : { name: form.name, words: form.words()?.trim(), sendable: form.sendable() },
        posts: t.replies.map(({ body }) => body.text ?? ""),
        box: t.box.getSnapshot().flatMap((p) => p.requests).length,
        waiting: t.box.getWaitingThanks()?.id ?? 0,
      });
    }
    form?.leave();
    out.push({ seed, steps });
    void pick;
  }
  writeFileSync(path.join(__dirname, `trace-${process.env.FAULT ?? "none"}-${FROM}.json`), JSON.stringify(out));
  expect(out).toHaveLength(ORDERS);
}, 1_200_000);
