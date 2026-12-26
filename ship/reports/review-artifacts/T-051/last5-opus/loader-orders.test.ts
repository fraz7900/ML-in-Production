// Review only (de22ac49): every order of two and three readings of LoaderStore against a small model written from the rule, not from the code.
// Rule: loading = a reading of this epoch is still out. Data = the newest answer. An error is said when the last one out fails, nothing newer has
// answered, and it is not a silent one over a list; an answer that counts takes it away.
import { LoaderStore } from "../../projects/yaarian/apps/mobile/src/hooks/loaderStore";

type Kind = "answer" | "fail" | "silentAnswer" | "silentFail";
const KINDS: Kind[] = ["answer", "fail", "silentAnswer", "silentFail"];
const orders = (n: number): number[][] => (n === 0 ? [[]] : orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, at) => [...o.slice(0, at), n - 1, ...o.slice(at)])));
const kinds = (n: number): Kind[][] => (n === 0 ? [[]] : kinds(n - 1).flatMap((k) => KINDS.map((one) => [...k, one])));
const settle = async () => { for (let i = 0; i < 4; i += 1) await Promise.resolve(); };

async function run(plan: Kind[], order: number[], list: boolean, epochAt: number | null): Promise<string[]> {
  const held: { resolve: (v: string) => void; reject: (e: unknown) => void }[] = [];
  const store = new LoaderStore<string>(() => new Promise((resolve, reject) => void held.push({ resolve, reject })));
  if (list) store.set("list");
  const wrong: string[] = [];
  plan.forEach((kind) => store.reload(kind.startsWith("silent") ? { silent: true } : undefined));
  let data: string | null = list ? "list" : null;
  let error = false;
  let loud = false; // 519: a failure that was asked for and is not said yet
  let newest = -1;
  let out = new Set(plan.map((_, i) => i));
  const extra = { on: false };
  for (const [step, i] of order.entries()) {
    if (epochAt === step) { store.dispose(); out = new Set([99]); extra.on = true; newest = -1; store.reload(); }
    const good = plan[i]!.toLowerCase().includes("answer");
    if (good) held[i]!.resolve(`v${i}`); else held[i]!.reject(new Error("offline"));
    await settle();
    if (!extra.on) {
      out.delete(i);
      if (good && i > newest) { newest = i; data = `v${i}`; error = false; loud = false; }
      else if (!good && i > newest) { loud ||= !plan[i]!.startsWith("silent"); if (out.size === 0 && (loud || data === null)) { error = true; loud = false; } }
    }
    const now = store.getSnapshot();
    if (now.loading !== out.size > 0) wrong.push(`step ${step}: loading ${now.loading}`);
    if (now.data !== data) wrong.push(`step ${step}: data ${now.data} not ${data}`);
    if ((now.error !== null) !== error) wrong.push(`step ${step}: error ${now.error} not ${error}`);
  }
  if (extra.on) {
    held.at(-1)!.resolve("new"); await settle();
    const now = store.getSnapshot();
    if (now.loading || now.data !== "new" || now.error !== null) wrong.push(`new epoch: ${JSON.stringify(now)}`);
  }
  return wrong;
}
for (const n of [2, 3]) {
  test(`every order of ${n} readings, with and without a list, with and without a new epoch`, async () => {
    const bad: string[] = [];
    let cases = 0;
    for (const plan of kinds(n)) for (const order of orders(n)) for (const list of [false, true]) for (const epochAt of [null, 0, 1, ...(n === 3 ? [2] : [])]) {
      cases += 1;
      const wrong = await run(plan, order, list, epochAt);
      if (wrong.length > 0) bad.push(`${plan.join(",")} | ${order.join("")} | list ${list} | epoch ${epochAt}: ${wrong.join("; ")}`);
    }
    console.log(`${n} readings: ${cases} cases, ${bad.length} wrong\n${bad.slice(0, 12).join("\n")}`);
    expect(bad).toEqual([]);
  });
}
