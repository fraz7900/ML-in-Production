/**
 * The random orders of s3f-opus-r5, with the new rule for Close, and with checks for the five small changes:
 * a report closed in the box stays closed; Try again is grey exactly when nothing can go; one tap sends at most one report
 * and one Block, never a Block that the box is already sending; the form stays open over a new choice and closes over the
 * old one; at the end every held report of the person shown is reached by refused retries.
 */
import { CALL_B, CALL_C } from "@app/test-support/callFakes";

import { KIM, listen, open, spoken, THANKS } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

beforeEach(() => {
  jest.useFakeTimers();
  listen();
});
afterEach(() => void jest.useRealTimers());

const CATEGORIES = ["Harassment", "Hate", "Someone under 18"];
const RUNS = Number(process.env.RUNS ?? 150);
const STEPS = 28;
const FIRST = Number(process.env.SEED ?? 1);

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const reportKey = (report: object) => JSON.stringify(report, Object.keys(report).sort());

test("every owed report is told, and nothing that arrived or was closed is", async () => {
  const wrong: string[] = [];
  const count = { steps: 0, sent: 0, failed: 0, late: 0, closed: 0, closedWhileSaid: 0, thanks: 0, formKept: 0, formClosed: 0, retriedBesideBlock: 0, drained: 0, drainedMany: 0 };
  for (let run = FIRST; run < FIRST + RUNS && wrong.length < 5; run += 1) {
    const next = random(run);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
    const w = await open();
    const owed = new Set<string>();
    const arrivedAt = new Map<string, number>();
    const trace: string[] = [];
    let step = 0;
    let onCall = false;
    let place: "tabs" | "chat" | "profile" = "tabs";
    let boxBlocks: number[] = []; // requests that are a Block sent by the box
    let choice = { sent: "", now: "" }; // what the form had when Send report was tapped, and what was tapped since
    const said = () => (w.outbox as any).said as { request: any; screen: string }[];
    const saidReports = () => said().filter((item) => item.request.kind === "report");
    const boxReports = () => w.outbox.getSnapshot().flatMap((person) => person.requests).filter((request) => request.kind === "report") as any[];
    const bad = (what: string) => wrong.push(`run ${run} step ${step}: ${what}\n      ${trace.join("; ")}`);
    const checkGrey = () => {
      const person = w.outbox.getSnapshot().at(-1);
      const button = w.button("Try again");
      if (person === undefined || button === undefined) return;
      const reportGoes = person.requests.some((r) => r.kind === "report") && !w.sent.some((i) => i.kind === "report" && i.state === "open");
      const blockBusy = boxBlocks.some((i) => w.sent[i]!.state === "open" && w.sent[i]!.body.accountId === person.accountId);
      const blockGoes = person.requests.some((r) => r.kind === "block") && !blockBusy;
      if (w.off(button) && (reportGoes || blockGoes)) bad(`Try again is grey although ${reportGoes ? "a report" : "the Block"} could go`);
      if (!w.off(button) && !reportGoes && !blockGoes) bad("Try again is free and has nothing to send");
    };
    const tryAgain = async () => {
      const person = w.outbox.getSnapshot().at(-1)!;
      const busy = boxBlocks.some((i) => w.sent[i]!.state === "open" && w.sent[i]!.body.accountId === person.accountId);
      const from = w.sent.length;
      await w.press("Try again");
      const fresh = w.sent.slice(from);
      if (fresh.filter((i) => i.kind === "report").length > 1 || fresh.filter((i) => i.kind === "block").length > 1) bad("one tap sent two of a kind");
      if (busy && fresh.some((i) => i.kind === "block")) bad("the box sent a Block twice");
      if (busy && fresh.length > 0) count.retriedBesideBlock += 1;
      fresh.forEach((item, i) => void (item.kind === "block" && boxBlocks.push(from + i)));
    };

    for (step = 1; step <= STEPS && wrong.length < 5; step += 1) {
      count.steps += 1;
      onCall = w.button("Decline") !== undefined || w.see().some((t) => /call (was|ended|can't)|No answer/.test(t));
      if (!onCall) place = w.button("Friends") !== undefined ? (w.button("Block") !== undefined ? "profile" : "tabs") : "chat";
      const pending = w.sent.flatMap((item, i) => (item.state === "done" ? [] : [i]));
      const people = w.outbox.getSnapshot();
      const options: [string, () => Promise<unknown>][] = [];
      const add = (name: string, weight: number, run_: () => Promise<unknown>) => {
        for (let i = 0; i < weight; i += 1) options.push([name, run_]);
      };
      const canPanel = w.button("Report") !== undefined;
      if (canPanel) {
        const category = pick(CATEGORIES);
        add(`send ${category}`, 5, async () => {
          const from = w.sent.length;
          await w.submit(category);
          if (w.sent.length > from) choice = { sent: category, now: category };
          else choice.now = category;
        });
        add("block", 1, () => w.press("Block"));
      }
      if (!onCall && place === "tabs") {
        add("chat Sam", 2, async () => (await w.press("Friends"), await w.press("Sam")));
        add("chat Kim", 1, async () => (await w.press("Friends"), await w.press("Kim")));
        add("profile Sam", 2, () => w.profile());
      }
      if (!onCall && place !== "tabs") add("Back", 2, () => w.press("Back"));
      if (!onCall && place === "chat") {
        const nth = next() < 0.5 ? 0 : 1;
        add(`message ${nth}`, 1, async () => (await w.press("Report message", nth), (choice = { ...choice, now: "message" })));
      }
      if (!onCall) add("ring", 1, () => w.ring(next() < 0.5 ? { caller: KIM, id: CALL_C } : { id: CALL_B }));
      if (w.button("Decline") !== undefined) add("Decline", 2, () => w.press("Decline"));
      const closes = w.buttons("Close").length;
      if (onCall && closes > (people.length > 0 ? 1 : 0))
        add("call Close", 2, async () => {
          for (const item of saidReports()) if (item.screen === "call" && !boxReports().some((held) => reportKey(held.report) === reportKey(item.request.report))) (owed.delete(reportKey(item.request.report)), (count.closed += 1));
          await w.press("Close", 0);
        });
      if (people.length > 0) {
        add("box Try again", 4, tryAgain);
        add("box Close", 1, async () => {
          const shown = people.at(-1)!.requests.filter((request) => request.kind === "report").at(-1) as any;
          if (shown !== undefined) {
            if (saidReports().some((item) => reportKey(item.request.report) === reportKey(shown.report))) count.closedWhileSaid += 1;
            owed.delete(reportKey(shown.report));
          }
          count.closed += 1;
          await w.press("Close");
        });
      }
      let settled: { i: number; how: string } | null = null;
      if (pending.length > 0) {
        const i = pick(pending);
        const how = pick(["ok", "lost", "limited"] as const);
        add(`answer ${i} ${how}`, 6, async () => {
          const item = w.sent[i]!;
          const inTime = item.state === "open";
          if (item.kind === "report") {
            if (how === "ok") {
              owed.delete(item.key);
              arrivedAt.set(item.key, step);
              if (!inTime) count.late += 1;
            } else if (inTime && !((arrivedAt.get(item.key) ?? -1) >= (item as any).step)) {
              owed.add(item.key);
              count.failed += 1;
            }
          }
          settled = { i, how };
          await w.answer(i, how);
        });
        add("30 s", 1, async () => {
          for (const item of w.sent) if (item.kind === "report" && item.state === "open" && !((arrivedAt.get(item.key) ?? -1) >= (item as any).step)) (owed.add(item.key), (count.failed += 1));
          await w.wait(30_000);
        });
      }
      const thanksBefore = w.live().includes(THANKS);
      const formBefore = w.send() !== undefined;
      const sentBefore = w.sent.length;
      const onWayBefore = w.sent.find((item) => item.kind === "report" && item.state === "open");
      const [name, act_] = pick(options);
      trace.push(name);
      spoken.length = 0;
      await act_();
      for (const item of w.sent.slice(sentBefore)) (item as any).step = step;
      count.sent += w.sent.length - sentBefore;

      const waiting = w.sent.filter((item) => item.kind === "report" && item.state === "open");
      if (waiting.length > 1) bad("two reports on their way");
      if (w.outbox.getReportOnWay() !== (waiting.length === 1)) bad(`the place is ${w.outbox.getReportOnWay()}, on their way ${waiting.length}`);
      for (const button of w.buttons("Sending…")) if (!w.off(button) || waiting.length === 0) bad("Sending… without a report, or not grey");
      if (waiting.length > 0 && w.button("Send report") !== undefined) bad("Send report while one is on its way");
      if (name === "block" && !w.sent.slice(sentBefore).some((item) => item.kind === "block")) bad("the Block was not sent");
      checkGrey();
      const heldKeys = [...boxReports().map((request) => reportKey(request.report)), ...saidReports().map((item) => reportKey(item.request.report))];
      for (const key of owed) if (!heldKeys.includes(key)) bad(`owed but not told: ${key}`);
      for (const key of heldKeys) if (!owed.has(key)) bad(`told as failed but arrived or closed: ${key}`);
      if (w.outbox.getSnapshot().length > 0 && !w.see().some((t) => /may not have been sent|We don't know if (Sam|Kim|this person) is blocked/.test(t))) bad("the box holds something and is not on screen");
      const lines = w.live().filter((t) => !/may not have been sent|We don't know/.test(t) && t !== THANKS && !/Blocked/.test(t));
      // While the very same report is on its way again its line is empty on purpose.
      if (saidReports().some((item) => reportKey(item.request.report) !== waiting[0]?.key) && lines.length === 0) bad("a screen should be saying a failure, and no line does");
      const thanked = (w.live().includes(THANKS) && !thanksBefore) || spoken.some((item) => item.text === THANKS);
      if (thanked) {
        count.thanks += 1;
        // Answered now, or given up now after 30 s; an equal report that arrived since it was sent counts too (601, 701).
        const which = settled as { i: number; how: string } | null;
        const item = which === null ? onWayBefore : w.sent[which.i];
        const arrived = item !== undefined && (which?.how === "ok" || (arrivedAt.get(item.key) ?? -1) >= (item as any).step);
        if (item?.kind !== "report" || !arrived) bad("a thanks for nothing");
        // The panel in front says it: its form is open exactly if another choice was made since.
        if (w.live().includes(THANKS) && !onCall && formBefore) {
          const kept = w.send() !== undefined;
          if (kept !== (choice.now !== choice.sent) && choice.now !== "message") bad(`the form is ${kept ? "open" : "closed"}, sent ${choice.sent}, chosen ${choice.now}`);
          if (kept) count.formKept += 1;
          else count.formClosed += 1;
        }
      }
    }
    // The end: everything on its way is given up, then the box is refused as often as it holds reports of that person.
    step = 99;
    await w.wait(30_000);
    const front = w.outbox.getSnapshot().at(-1);
    const toReach = (front?.requests ?? []).filter((r) => r.kind === "report").map((r: any) => reportKey(r.report));
    if (wrong.length < 5 && toReach.length > 0) {
      const from = w.sent.length;
      for (let i = 0; i < toReach.length; i += 1) {
        const before = w.sent.length;
        await tryAgain();
        for (let k = before; k < w.sent.length; k += 1) await w.answer(k, "limited");
        checkGrey();
      }
      const reached = w.sent.slice(from).filter((i) => i.kind === "report").map((i) => i.key);
      if ([...reached].sort().join() !== [...toReach].sort().join()) bad(`not every held report was reached: ${reached.length} of ${toReach.length}`);
      count.drained += 1;
      if (toReach.length > 1) count.drainedMany += 1;
    }
    await w.close();
  }
  process.stdout.write(`\n[random] ${JSON.stringify(count)}\n${wrong.join("\n")}\n`);
  expect(wrong).toEqual([]);
}, 600_000);
