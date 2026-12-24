/**
 * Seeded scripts over the whole app: chat, profile, call, box, two people, answers in any order, 30 s limits, late
 * answers. Kept beside it: which reports are owed to the person (failed, not arrived since, not closed by them).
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

test("every owed report is told, and nothing that arrived is", async () => {
  const wrong: string[] = [];
  const count = { steps: 0, sent: 0, failed: 0, late: 0, closed: 0, thanks: 0, together: 0 };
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
    const said = () => (w.outbox as any).said as { request: any; screen: string }[];
    const saidReports = () => said().filter((item) => item.request.kind === "report");
    const boxReports = () => w.outbox.getSnapshot().flatMap((person) => person.requests).filter((request) => request.kind === "report") as any[];
    const bad = (what: string) => wrong.push(`run ${run} step ${step}: ${what}\n      ${trace.join("; ")}`);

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
        add(`send ${category}`, 5, () => w.submit(category));
        if (next() < 0.25) add("block", 1, () => w.press("Block"));
      }
      if (!onCall && place === "tabs") {
        add("chat Sam", 2, async () => (await w.press("Friends"), await w.press("Sam")));
        add("chat Kim", 1, async () => (await w.press("Friends"), await w.press("Kim")));
        add("profile Sam", 2, () => w.profile());
      }
      if (!onCall && place !== "tabs") add("Back", 2, () => w.press("Back"));
      if (!onCall && place === "chat") add("message", 1, () => w.press("Report message", next() < 0.5 ? 0 : 1));
      if (!onCall) add("ring", 1, () => w.ring(next() < 0.5 ? { caller: KIM, id: CALL_C } : { id: CALL_B }));
      if (w.button("Decline") !== undefined) add("Decline", 2, () => w.press("Decline"));
      const closes = w.buttons("Close").length;
      if (onCall && closes > (people.length > 0 ? 1 : 0))
        add("call Close", 2, async () => {
          for (const item of saidReports()) if (item.screen === "call" && !boxReports().some((held) => reportKey(held.report) === reportKey(item.request.report))) (owed.delete(reportKey(item.request.report)), (count.closed += 1));
          await w.press("Close", 0);
        });
      if (people.length > 0) {
        add("box Try again", 3, () => w.press("Try again"));
        add("box Close", 1, async () => {
          const shown = people.at(-1)!.requests.filter((request) => request.kind === "report").at(-1) as any;
          if (shown !== undefined && !saidReports().some((item) => reportKey(item.request.report) === reportKey(shown.report))) owed.delete(reportKey(shown.report));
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
      const heldKeys = [...boxReports().map((request) => reportKey(request.report)), ...saidReports().map((item) => reportKey(item.request.report))];
      for (const key of owed) if (!heldKeys.includes(key)) bad(`owed but not told: ${key}`);
      for (const key of heldKeys) if (!owed.has(key)) bad(`told as failed but arrived or closed: ${key}`);
      if (w.outbox.getSnapshot().length > 0 && !w.see().some((t) => /may not have been sent|We don't know if (Sam|Kim|this person) is blocked/.test(t))) bad("the box holds something and is not on screen");
      const lines = w.live().filter((t) => !/may not have been sent|We don't know/.test(t) && t !== THANKS && !/Blocked/.test(t));
      // While the very same report is on its way again its line is empty on purpose.
      if (saidReports().some((item) => reportKey(item.request.report) !== waiting[0]?.key) && lines.length === 0) bad("a screen should be saying a failure, and no line does");
      if (saidReports().length > 1) count.together += 1;
      const thanked = (w.live().includes(THANKS) && !thanksBefore) || spoken.some((item) => item.text === THANKS);
      if (thanked) {
        count.thanks += 1;
        // Answered now, or given up now after 30 s; an equal report that arrived since it was sent counts too (601, 701).
        const which = settled as { i: number; how: string } | null;
        const item = which === null ? onWayBefore : w.sent[which.i];
        const arrived = item !== undefined && (which?.how === "ok" || (arrivedAt.get(item.key) ?? -1) >= (item as any).step);
        if (item?.kind !== "report" || !arrived) bad("a thanks for nothing");
      }
    }
    await w.close();
  }
  process.stdout.write(`\n[random] ${JSON.stringify(count)}\n${wrong.join("\n")}\n`);
  expect(wrong).toEqual([]);
}, 600_000);
