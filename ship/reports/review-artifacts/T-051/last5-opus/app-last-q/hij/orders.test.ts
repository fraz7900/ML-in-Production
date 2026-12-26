// Review only, A7b1 with the repair of 286 (FAULT=fix): random orders of what the friend does, what the phone does and
// when and how each answer arrives. An answer holds what the server said when it was asked.
import { app, fakes, unfake, press, turn, FRIEND, no, jsonResponse } from "./app";
import { FRIENDSHIP, makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { CHAT_GONE_REPORT_TEXT, CHAT_GONE_TEXT } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/goneTexts";

beforeEach(() => fakes());
afterEach(() => unfake());

const LIST = "GET /v1/friendships";
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const SECOND = "fshp_ZZZZZZZZZZZZZZZZZZZZZZ";
const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);

async function round(seed: number) {
  const roll = dice(seed * 7919 + 13);
  const a = await app();
  // "there": the friendship of the open chat. "second": a new friendship with the same person.
  let state: "there" | "away" | "second" = "there";
  let final = false; // blocked or deleted: this friendship never comes back
  let absentRead = false; // some read that the phone was given said that it is gone
  const waiting: (() => void)[] = [];
  let holding = false;
  const answer = (line: string) => {
    const seen = state;
    const fate = holding ? roll() : 1;
    const make = () => {
      if (fate < 0.2) return no(503, "internal");
      const here = seen === "there";
      if (!here) absentRead = true;
      if (line === HISTORY) return here ? jsonResponse({ items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] }) : no(404, "not_found");
      const id = here ? FRIENDSHIP : seen === "second" ? SECOND : null;
      return jsonResponse({ items: id === null ? [] : [{ id, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
    };
    if (!holding) return make();
    return new Promise<Response>((resolve) => waiting.push(() => resolve(make())));
  };
  a.answers.set(LIST, () => answer(LIST));
  a.answers.set(HISTORY, () => answer(HISTORY));
  const s = await a.start();
  try {
    await a.online();
    await press(s, "calm_fox");
    await turn();
    expect(s.text()).toContain("hello abc");
    const form = roll() < 0.35;
    if (form) await press(s, "Report");
    holding = true;
    for (let step = 0; step < 12; step += 1) {
      const pick = roll();
      if (pick < 0.12) { if (!final && state !== "second") state = "away"; }
      else if (pick < 0.2) { if (!final && state === "away") state = "there"; }
      else if (pick < 0.26) { state = "away"; final = true; }
      else if (pick < 0.32) { if (final) state = "second"; }
      else if (pick < 0.5) await a.front();
      else if (pick < 0.62) await a.online();
      else if (waiting.length > 0) { waiting.splice(Math.floor(roll() * waiting.length), 1)[0]!(); await turn(); }
      const open = s.text().includes("hello abc");
      const gone = s.text().includes(CHAT_GONE_TEXT) || s.text().includes(CHAT_GONE_REPORT_TEXT);
      if (gone && !absentRead) throw new Error("closed although no read said so");
      if (open && gone) throw new Error("open and closed at once");
    }
    // Everything arrives, then one more return with good answers.
    while (waiting.length > 0) { waiting.splice(Math.floor(roll() * waiting.length), 1)[0]!(); await turn(); }
    holding = false;
    await a.front();
    await turn();
    const text = s.text();
    const open = text.includes("hello abc");
    if (state !== "there" && open) throw new Error("stays although the last read says gone");
    if (!absentRead && !open) throw new Error("closed although the friend never went");
    if (text.includes(CHAT_GONE_REPORT_TEXT) !== (form && absentRead && !open)) throw new Error(`report form: ${form} ${absentRead} ${open} ${text}`);
    if (state === "there" && !open && !form && !text.includes("calm_fox")) throw new Error("the friend is back but not in the list");
    expect(s.errors.map(String)).toEqual([]);
    return { open, closed: !open, form };
  } finally {
    s.render(null);
  }
}

const PART = [0, 1, 2, 3];
test.each(PART)("random orders, part %i", async (part) => {
  const bad: string[] = [];
  let closed = 0;
  let open = 0;
  for (let seed = part * 30; seed < part * 30 + 30; seed += 1) {
    try {
      const end = await round(seed);
      if (end.closed) closed += 1;
      else open += 1;
    } catch (error) {
      bad.push(`${seed}: ${String(error).split("\n")[0]}`);
    }
    fakes();
  }
  console.log(`part ${part}: ${closed} closed, ${open} open, ${bad.length} bad`);
  expect(bad).toEqual([]);
  expect(closed).toBeGreaterThan(3);
  expect(open).toBeGreaterThan(0);
}, 60_000);
