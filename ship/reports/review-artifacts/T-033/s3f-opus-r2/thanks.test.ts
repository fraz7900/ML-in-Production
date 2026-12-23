/**
 * Round 2: random orders of reports, late acceptances, refusals, Back, opening again, in the whole app with real React.
 * After every step: may "Thanks" stand there, and does the newest report always get a word? COPY=prev is c7e2ce5b.
 */
import { AccessibilityInfo } from "react-native";

import { BLOCK_DOUBT, BOX_REPORT, OFFLINE, THANKS, world } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);

const SEQUENCES = Number(process.env.SEQUENCES ?? 300);
const STEPS = 12;

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

interface Attempt { kind: string; key: string; start: number; visit: number; answer: "ok" | "no" | null; arrived: number | null }

async function play(next: () => number) {
  const w = world();
  const app = await w.open();
  const tries: Attempt[] = [];
  const log: string[] = [];
  const problems: string[] = [];
  let clock = 0;
  let visit = 0;
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
  const isOpen = () => app.buttons("Block").length > 0;
  const problem = (kind: string) => problems.push(`${kind} after ${log.join(" ")}`);
  const line = (which: 0 | 1) => app.live()[which] ?? "";
  for (let step = 0; step < STEPS; step += 1) {
    const waiting = tries.flatMap((one, index) => (one.answer === null ? [index] : []));
    const lateable = tries.flatMap((one, index) => (one.kind === "report" && one.arrived === null ? [index] : []));
    const moves = [
      ...(isOpen() ? ["H", "H", "H", "T", "T", "B", "K"] : ["O", "O", "O"]),
      ...(app.buttons("Try again").length > 0 ? ["Y"] : []),
      ...waiting.flatMap(() => ["ok", "no", "no"]),
      ...(lateable.length > 0 ? ["late", "late"] : []),
    ];
    const move = pick(moves);
    const before = isOpen() ? [line(0), line(1)] : null;
    const spoken = announce.mock.calls.length;
    let index = -1;
    if (move === "H" || move === "T") await app.report(move === "H" ? "Harassment" : "Hate");
    else if (move === "B") await app.press("Block");
    else if (move === "K") await app.press("Back");
    else if (move === "O") { visit += 1; await app.press("Sam"); }
    else if (move === "Y") await app.press("Try again");
    else if (move === "late") {
      index = pick(lateable);
      tries[index]!.arrived = ++clock;
      await w.late(index);
    } else {
      index = pick(waiting);
      const one = tries[index]!;
      one.answer = move as "ok" | "no";
      if (move === "ok") one.arrived = ++clock;
      await w.answer(index, move === "ok");
    }
    log.push(index < 0 ? move : `${index}${move}`);
    for (let i = tries.length; i < w.sent.length; i += 1) {
      const item = w.sent[i]!;
      tries.push({ kind: item.kind, key: item.kind === "block" ? "block" : `report ${String(item.input.category)}`, start: ++clock, visit: move === "Y" ? -1 : visit, answer: null, arrived: null });
    }
    if (!isOpen()) continue;

    // The other kind's line is never touched, by a new attempt or by an answer.
    if (before !== null) {
      const touched = move === "B" || (index >= 0 && tries[index]!.kind === "block") ? 1 : 0;
      if (move !== "Y" && move !== "O" && line(touched) !== before[touched]) problem("OTHER LINE CHANGED");
      if ((move === "H" || move === "T") && line(1) !== "") problem("REPORT LINE NOT EMPTIED");
      if (move === "B" && line(0) !== "") problem("BLOCK LINE NOT EMPTIED");
    }
    const mine = tries.filter((one) => one.kind === "report" && one.visit === visit);
    const arrivedAt = (key: string) => Math.max(0, ...tries.filter((one) => one.key === key).map((one) => one.arrived ?? 0));
    const newest = mine.at(-1);
    if (line(1) === THANKS && before?.[1] !== THANKS) {
      // Newly said: by a refusal only for a report that did arrive, after it was sent, and only the newest.
      if (index < 0) problem("THANKS WITHOUT AN ANSWER");
      else {
        const one = tries[index]!;
        if (arrivedAt(one.key) <= one.start) problem("THANKS FOR A REPORT THAT DID NOT ARRIVE");
        if (move === "no" && one !== newest) problem("THANKS BY A REFUSAL WHILE A NEWER REPORT");
        if (move === "no" && before?.[1] === OFFLINE) problem("THANKS BY A REFUSAL OVER A FAILURE");
        // Something the person was never told: a failed report of this visit that never arrived and that no newer report replaced.
      }
      if (process.env.HEAR !== "0" && announce.mock.calls.length === spoken) problem("THANKS NOT ANNOUNCED");
    }
    // The newest report here has its answer: the person has a word about it.
    if (newest !== undefined && newest.answer !== null && line(1) === "") {
      const laterGood = arrivedAt(newest.key) > newest.start;
      if (move === "no" && tries[index] === newest) problem("SILENT REFUSAL OF THE NEWEST"); // what 701 was
      problem(laterGood ? "NO WORD: it arrived" : "NO WORD: it never arrived");
    }
    // A failure said must be about something refused in this visit.
    if (line(1) === OFFLINE && !mine.some((one) => one.answer === "no")) problem("FALSE REPORT FAILURE");
    if (line(0) === BLOCK_DOUBT && !tries.some((one) => one.kind === "block" && one.answer === "no")) problem("FALSE BLOCK FAILURE");
  }
  void BOX_REPORT;
  await app.close();
  return problems;
}

test("thanks", async () => {
  const next = random(Number(process.env.SEED ?? 11));
  const problems: string[] = [];
  for (let index = 0; index < SEQUENCES; index += 1) problems.push(...(await play(next)));
  const kinds = new Map<string, string[]>();
  for (const one of problems) {
    const kind = one.split(" after ")[0]!;
    kinds.set(kind, [...(kinds.get(kind) ?? []), one]);
  }
  for (const [kind, list] of kinds) process.stdout.write(`${kind}: ${list.length}\n   ${[...list].sort((a, b) => a.length - b.length).slice(0, 4).join("\n   ")}\n`);
  process.stdout.write(`sequences ${SEQUENCES}, problems ${problems.length}\n`);
  expect(problems).toEqual([]);
}, 110_000);
