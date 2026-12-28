// Question 1: the old loop (base, verbatim) and the new one, given the same script of answers by a pool that is no database.
// Compared: every statement with its values, every pause, every word with its place, and the marks (through the next list).
// @ts-nocheck
import { createEraseLoop as oldLoop } from "./old-loop.ts";
import { createEraseLoop as newLoop } from "@erase/loop.js";

function random(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

async function play(create: any, seed: number, mode: "off" | "chats") {
  const dice = random(seed);
  const shape = { errors: dice() * 0.15, late: dice(), stopAt: dice() < 0.3 ? Math.floor(dice() * 120) : Infinity,
    slow: dice() < 0.5 ? 400 : 5, more: dice(), listError: dice() * 0.3, wait: dice() * 0.3 };
  const budgetMs = [0, 100, 1000, 10_000][Math.floor(dice() * 4)];
  const trace: any[] = [];
  let clock = 1000, count = 0, loop: any, closing: Promise<void> | undefined;
  const seen: Record<string, number> = {};
  const answer = (text: string, values?: unknown[]) => {
    trace.push([text.replace(/\s+/g, " "), values ?? null]);
    clock += dice() * shape.slow;
    if (count++ === shape.stopAt) { trace.push("close"); closing = loop.close(); }
    const control = /^(BEGIN|COMMIT|ROLLBACK|SET )/.test(text);
    if (!control && /ORDER BY/.test(text) && /to_char/.test(text)) {
      if (dice() < shape.listError) throw new Error("list");
      const from = Math.floor(dice() * 20), n = Math.floor(dice() * 8);
      return { rows: Array.from({ length: n }, (_, i) => ({ id: `f${from + i}`, ended: `t${from + i}` })), rowCount: n };
    }
    if (!control && dice() < shape.errors) throw Object.assign(new Error("x"), dice() < 0.5 ? { code: "55P03" } : {});
    if (control && dice() < shape.errors / 20) throw new Error("Query read timeout");
    if (/WITH sample/.test(text)) {
      const behind = dice() < shape.wait;
      return { rows: [{ line: new Date(0), behind, ahead: false }], rowCount: 1 };
    }
    if (/^SELECT 1 FROM friendships/.test(text)) return dice() < shape.late ? { rows: [{}], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (/DELETE FROM messages/.test(text)) { const n = dice() < shape.more ? 1 + Math.floor(dice() * 500) : 0; return { rows: [], rowCount: n }; }
    if (/UPDATE friendships/.test(text)) return dice() < 0.6 ? { rows: [{ id: "x" }], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (/count\(\*\)/.test(text)) return { rows: [{ c: dice() < 0.5 ? 0 : 3 }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  const query = async (request: any, values?: unknown[]) =>
    typeof request === "string" ? answer(request, values) : answer(request.text, request.values);
  const pool = { query, connect: async () => ({ query, release: (e?: unknown) => trace.push(["release", Boolean(e)]) }) };
  loop = create({ pool, mode, budgetMs, warn: (w: string) => trace.push(["word", w, clock]), now: () => clock,
    pause: async (ms: number) => { trace.push(["pause", ms]); clock += ms; } });
  for (let minute = 0; minute < 6; minute++) {
    trace.push(["minute", minute]);
    await loop.tick();
    clock += 60_000 * dice();
  }
  await closing;
  // The statement cap that transact derives from the real clock differs by a millisecond between two runs.
  return trace.map((entry) => JSON.stringify(entry).replace(/statement_timeout = \d+/g, "statement_timeout = N"));
}

it("old and new loop do the same, statement for statement", async () => {
  const seenKinds = new Map<string, number>();
  let statements = 0, oneListLess = 0;
  for (let seed = 1; seed <= 6000; seed++) {
    const mode = seed % 6 === 0 ? "off" : "chats";
    const before = await play(oldLoop, seed, mode), after = await play(newLoop, seed, mode);
    // The one known difference: stopped while the question for a late chat runs, the old loop still asked the list once
    // (and could say that it failed); the new one does not.
    const closed = before.indexOf('"close"');
    if (closed > 0 && before.length > after.length && before[closed - 1].includes("60 hours")) {
      const list = before.findIndex((entry, i) => i > closed && entry.includes("to_char"));
      const without = before.filter((entry, i) => i !== list && !(i === list + 1 && entry.includes("erase_failed")));
      if (list > 0 && JSON.stringify(without) === JSON.stringify(after)) { oneListLess++; continue; }
    }
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      const at = before.findIndex((entry, i) => entry !== after[i]);
      throw new Error(`seed ${seed} mode ${mode} differs at ${at}:\nOLD ${before.slice(Math.max(0, at - 6), at + 4).join("\n    ")}\nNEW ${after.slice(Math.max(0, at - 6), at + 4).join("\n    ")}`);
    }
    statements += before.length;
    for (const word of ["close", "\"pause\"", "erase_failed", "erase_late", "erase_waits_for_clock", "CASE WHEN", "chat_erased_at = clock"]) {
      if (before.some((entry) => entry.includes(word))) seenKinds.set(word, (seenKinds.get(word) ?? 0) + 1);
    }
  }
  console.log("runs 6000, stopped one list earlier", oneListLess, "entries", statements, Object.fromEntries(seenKinds));
});
