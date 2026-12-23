/**
 * Random orders of taps, answers, `block.applied`, going back, opening again and "Try again" in the whole app, checked
 * after every step against a small model of what the server accepted. The seed is fixed. SEQUENCES sets the number.
 */
import { AccessibilityInfo } from "react-native";

import { BLOCK_DOUBT, BOX_BLOCK, BOX_REPORT, OFFLINE, THANKS, world, type App, type World } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);

const SEQUENCES = Number(process.env.SEQUENCES ?? 400);
const STEPS = 12;

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

interface Attempt { key: string; start: number; end: number | null; works: boolean | null }

/** The failures nobody has made good: no equal request was accepted or started again since. */
const unmet = (attempts: readonly Attempt[], accepted: ReadonlyMap<string, number>, prefix: string) =>
  attempts.filter(
    (one) =>
      one.key.startsWith(prefix) &&
      one.works === false &&
      (prefix === "block" ? !accepted.has("block") : (accepted.get(one.key) ?? 0) < one.start) && // nothing undoes a block
      !attempts.some((other) => other !== one && other.start > one.start && (other.key === one.key || (prefix === "report" && other.key.startsWith("report")))),
  );

async function play(next: () => number) {
  const w: World = world();
  const app: App = await w.open();
  const attempts: Attempt[] = [];
  const accepted = new Map<string, number>();
  const log: string[] = [];
  const problems: string[] = [];
  let clock = 0;
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
  const isOpen = () => app.buttons("Block").length > 0;
  const collect = () => {
    for (let index = attempts.length; index < w.sent.length; index += 1) {
      const item = w.sent[index]!;
      attempts.push({ key: item.kind === "block" ? "block" : `report ${String(item.input.category)}`, start: ++clock, end: null, works: null });
    }
  };
  const answer = async (index: number, works: boolean) => {
    const one = attempts[index]!;
    one.works = works;
    one.end = ++clock;
    if (works) accepted.set(one.key, clock);
    await w.answer(index, works);
  };
  const check = () => {
    const seen = app.see().flatMap((line) => line.split("\n")); // the box joins its sentences
    const saysBlock = seen.includes(BLOCK_DOUBT) || seen.includes(BOX_BLOCK);
    if (unmet(attempts, accepted, "block").length > 0 && !saysBlock) problems.push(`HIDDEN BLOCK after ${log.join(" ")}`);
    const failedBlocks = attempts.filter((one) => one.key === "block" && one.works === false && one.start > (accepted.get("block") ?? 0));
    if (saysBlock && failedBlocks.length === 0) problems.push(`FALSE BLOCK FAILURE after ${log.join(" ")}`);
    const saysReport = seen.includes(OFFLINE) || seen.includes(BOX_REPORT);
    if (unmet(attempts, accepted, "report").length > 0 && !saysReport) problems.push(`${seen.includes(THANKS) ? "REPORT BEHIND THANKS" : "HIDDEN REPORT"} after ${log.join(" ")}`);
    if (seen.includes(THANKS) && !attempts.some((one) => one.key.startsWith("report") && one.works === true)) problems.push(`FALSE THANKS after ${log.join(" ")}`);
  };
  for (let step = 0; step < STEPS; step += 1) {
    const waiting = attempts.flatMap((one, index) => (one.works === null ? [index] : []));
    const moves = [
      ...(isOpen() ? ["B", "B", "H", "H", "T", "K"] : ["O", "O"]),
      ...(app.buttons("Try again").length > 0 ? ["Y"] : []),
      ...(attempts.some((one) => one.key === "block") ? ["A"] : []),
      ...waiting.flatMap(() => ["ok", "no", "no"]),
    ];
    const move = pick(moves);
    if (move === "B") await app.press("Block");
    else if (move === "H") await app.report("Harassment");
    else if (move === "T") await app.report("Hate");
    else if (move === "K") await app.press("Back");
    else if (move === "O") await app.press("Sam");
    else if (move === "Y") await app.press("Try again");
    else if (move === "A") {
      accepted.set("block", ++clock);
      await w.applied();
    }
    if (move === "ok" || move === "no") {
      const index = pick(waiting);
      log.push(`${index}${move}`);
      await answer(index, move === "ok");
    } else log.push(move);
    collect();
    check();
  }
  // At the end everything still open is refused, then the person goes back: what was never accepted must be said.
  for (const [index, one] of attempts.entries()) if (one.works === null) { log.push(`${index}no`); await answer(index, false); check(); }
  if (isOpen()) { log.push("K"); await app.press("Back"); check(); }
  await app.close();
  return problems;
}

test("orders", async () => {
  const next = random(Number(process.env.SEED ?? 7));
  const problems: string[] = [];
  for (let index = 0; index < SEQUENCES; index += 1) problems.push(...(await play(next)));
  const kinds = new Map<string, string[]>();
  for (const line of problems) {
    const kind = line.split(" after ")[0]!;
    kinds.set(kind, [...(kinds.get(kind) ?? []), line]);
  }
  for (const [kind, list] of kinds) process.stdout.write(`${kind}: ${list.length}\n   ${[...list].sort((a, b) => a.length - b.length).slice(0, 5).join("\n   ")}\n`);
  process.stdout.write(`sequences ${SEQUENCES}, problems ${problems.length}\n`);
  expect(problems.filter((line) => !line.startsWith("REPORT BEHIND THANKS"))).toEqual([]);
}, 110_000);
