// Review only (F5f, O): random orders. PART=0..3 picks the seeds. The model: each receipt that is `unseen` while the app is
// there is said exactly once, two that wait together are one saying (752, known); an answer in time is said at most once.
import { action, begin, deferred, end, FRIENDSHIP, jsonResponse, press, REPORT, THANKS, type Mounted } from "./saved/remount"; // first: one React for all
import { bar, boxOf, broken, cover, lift, ok, openTile, PROFILE, seenNow, start } from "./hand";

afterEach(() => end());
void FRIENDSHIP;
const PART = Number(process.env.PART ?? "0");
const SEEDS = Number(process.env.SEEDS ?? "24");
const STEPS = 45;
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

for (let n = 0; n < SEEDS; n += 1) {
  const seed = PART * 1000 + n + 1;
  test(`seed ${seed}`, async () => {
    const roll = random(seed);
    const os = roll() < 0.5 ? "ios" : "android";
    begin(os);
    const { ears, q } = await start(os);
    let app: Mounted = q.app;
    const box = boxOf(q);
    const pending: ReturnType<typeof deferred<Response>>[] = [];
    q.answers.set(REPORT, () => { const post = deferred<Response>(); pending.push(post); return post.promise; });
    const good = q.answers.get(PROFILE)!;
    let held: ReturnType<typeof deferred<Response>> | null = null;
    let receipts: boolean[] = [];
    let shared = 0;
    let expected = 0;
    let knownUnder = 0;
    let covered = false;
    box.onSent((request, unseen) => { if (request.kind === "report") receipts.push(unseen); });
    const queue = box.queueThanks.bind(box);
    box.queueThanks = () => { const waits = box.getWaitingThanks(); if (waits !== null && !waits.said) shared += 1; queue(); };
    // A receipt that comes while no screen of the app is there is taken by nobody (as before F5e): not counted.
    const log: string[] = [];
    const has = (label: string) => action(app, label) !== undefined;
    const step = async (name: string, run: () => Promise<unknown>) => {
      receipts = [];
      const sharedBefore = shared;
      const [saidBefore, underBefore] = [ears.said(), ears.underCover()];
      await run();
      const late = receipts.filter((unseen) => unseen).length;
      expected += late - (shared - sharedBefore);
      // F-T-048-795 (e.test.ts): a form's own later attempt fails, and it thanks for the receipt that came before. Counted, so
      // that other faults behind it are seen. KNOWN795=0 leaves it out again.
      if (name !== "answer" && process.env.KNOWN795 !== "0" && receipts.length === 1 && receipts[0] === false && late === 0) {
        expected += ears.said() - saidBefore;
        knownUnder += ears.underCover() - underBefore;
        if (ears.said() > saidBefore) log.push("795");
      }
      log.push(`${name}[${receipts.join()}] said ${ears.said()}/${expected}${box.getWaitingThanks() === null ? "" : box.getWaitingThanks()!.said ? " S" : " W"}`);
      const waits = box.getWaitingThanks();
      if (waits !== null && !waits.said && !covered && !box.hasOpenForm() && !has("Not now")) throw new Error(`free, and yet unsaid ${os} ${seed}\n${log.join("\n")}`);
    };
    /** An answer in time is said by its own form or by nobody (743 and under a cover: known); it is taken as seen. */
    const inTime = async (run: () => Promise<unknown>) => {
      const before = ears.said();
      const waiting = box.getWaitingThanks();
      const under = ears.underCover();
      await step("answer", run);
      if (receipts.length === 1 && receipts[0] === false && covered) knownUnder += ears.underCover() - under; // known: in time, under a cover
      if (receipts.length === 1 && receipts[0] === false && true) {
        // Another receipt that waited may be said in the same step: that one is counted already.
        const now = box.getWaitingThanks();
        const freed = waiting !== null && !waiting.said && (now === null || now.said) ? 1 : 0;
        expected += Math.min(1, ears.said() - before - freed);
      }
    };
    const ops: Record<string, () => Promise<unknown>> = {
      send: async () => {
        // On the way to a chat first, so that most runs have several receipts.
        if (!has("Report message") && has("Back")) await ops.back!();
        if (!has("Report message") && has("Friends")) { await step("Friends", () => press(app, "Friends")); await ops.open!(); }
        if (!has("Report message")) return;
        const message = Math.floor(roll() * 3);
        await step(`send${message}`, async () => {
          await press(app, "Report message", message);
          if (has("Harassment")) await press(app, "Harassment");
          if (has("Send report")) await press(app, "Send report");
          if (roll() < 0.8 && has("Back")) await press(app, "Back");
        });
      },
      form: async () => { if (has("Report message")) await step("form", () => press(app, "Report message", Math.floor(roll() * 3))); },
      back: async () => { if (has("Back")) await step("back", () => press(app, "Back")); },
      accept: async () => { const post = pending.splice(Math.floor(roll() * pending.length), 1)[0]; if (post) await inTime(async () => { post.resolve(ok()); await app.pass(); }); },
      fail: async () => { const post = pending.splice(Math.floor(roll() * pending.length), 1)[0]; if (post) await step("fail", async () => { post.resolve(broken()); await app.pass(); }); },
      late: async () => step("31s", () => app.pass(31000)),
      again: async () => { if (has("Try again")) await step("again", () => press(app, "Try again")); },
      tab: async () => {
        const label = ["Friends", "Find friends", "Requests"][Math.floor(roll() * 3)]!;
        if (!has(label)) return;
        const before = ears.said();
        await step(label, () => press(app, label));
        void before;
      },
      open: async () => step("open", () => openTile(app)),
      cover: async () => { if (!covered) await step("cover", async () => { covered = await cover(q, app); }); },
      uncover: async () => { if (has("Not now")) await step("uncover", async () => { await press(app, "Not now"); covered = false; }); },
      rebuild: async () => {
        const kind = Math.floor(roll() * 3);
        const wait = deferred<Response>();
        held = kind === 1 ? wait : null;
        q.answers.set(PROFILE, kind === 0 ? good : kind === 1 ? () => wait.promise : broken);
        if (roll() < 0.5) await step(`rebuild${kind}`, async () => { app.unmount(); app = q.rebuild(); await app.pass(); });
        else await step(`suspend${kind}`, async () => { await bar(q, app); await lift(q, app); });
      },
      profile: async () => step("profile", async () => {
        q.answers.set(PROFILE, good);
        held?.resolve(await good());
        held = null;
        await app.pass();
        if (!has("Settings") && !covered && has("Try again")) await press(app, "Try again");
      }),
    };
    const weighted = ["send", "send", "send", "form", "back", "back", "accept", "accept", "accept", "fail", "late", "again", "tab", "open", "open", "cover", "uncover", "uncover", "rebuild", "profile"];
    try {
      for (let i = 0; i < STEPS; i += 1) await ops[weighted[Math.floor(roll() * weighted.length)]!]!();
      // The end: nothing lies over it, no form is open.
      await ops.uncover!();
      await ops.profile!();
      for (let i = 0; i < 3 && has("Back"); i += 1) await ops.back!();
      await app.pass(1000);
      const out = JSON.stringify({ os, seed, said: ears.said(), expected, underCover: ears.underCover(), fromStart: ears.filledFromStart() });
      if (ears.said() !== expected || ears.underCover() !== knownUnder || ears.filledFromStart() !== 0) throw new Error(`${out}\n${log.join("\n")}`);
      const waits = box.getWaitingThanks();
      if (waits !== null && !waits.said && !box.hasOpenForm()) throw new Error(`waits for ever ${out}\n${log.join("\n")}`);
      if (seenNow(app) && has("Settings")) { await press(app, "Settings"); expect(seenNow(app)).toBe(false); expect(ears.said()).toBe(expected); }
      expect(app.problems.filter((one) => !one.includes("act("))).toEqual([]);
      console.log("ok", out, `receipts said ${expected}`);
    } finally { app.unmount(); }
  });
}
void jsonResponse; void THANKS;
