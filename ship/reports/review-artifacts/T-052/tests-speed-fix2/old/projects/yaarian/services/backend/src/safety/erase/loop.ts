// T-052 F6: the background loop that advances `erase_line` (in all modes) and erases due chats when ERASING=chats.
// Emits only fixed words (`erase_failed`, `erase_waits_for_clock`, `erase_late`), each at most once a minute,
// with no id and no number.
import type { Pool } from "pg";

import { one } from "../../db.js";
import type { EraseLogWord } from "../../logging.js";
import { CHAT_ERASE_PAUSE_MS, eraseChatStep } from "./chat-step.js";
import { dueForChatEraseSql, endedForGoodAtSql } from "./ended.js";
import { advanceLine } from "./line.js";

export type { EraseLogWord };

export const ERASE_TICK_INTERVAL_MS = 60_000;
export const ERASE_MINUTE_BUDGET_MS = 10_000;
export const ERASE_LATE_HOURS = 60;
const CANDIDATE_LIMIT = 500;

export interface EraseLoopOptions {
  pool: Pool;
  mode: "off" | "chats";
  warn: (code: EraseLogWord) => void;
  now?: () => number;
  pause?: (ms: number) => Promise<void>;
  tickMs?: number;
  budgetMs?: number;
  candidateLimit?: number;
}

const defaultPause = (ms: number) => new Promise<void>((resolve) => {
  const timer = setTimeout(resolve, ms);
  timer.unref();
});

export function createEraseLoop(options: EraseLoopOptions) {
  const now = options.now ?? (() => performance.now());
  const pause = options.pause ?? defaultPause;
  const tickMs = options.tickMs ?? ERASE_TICK_INTERVAL_MS;
  const budgetMs = options.budgetMs ?? ERASE_MINUTE_BUDGET_MS;
  const candidateLimit = options.candidateLimit ?? CANDIDATE_LIMIT;

  const lastWordAt = new Map<EraseLogWord, number>();
  // Place (microsecond-exact ended timestamp as text, and id) of the last pair finished; survives any number of failures.
  let mark: { ended: string; id: string } | undefined;
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;
  let stopped = false;

  const emit = (word: EraseLogWord) => {
    const t = now();
    if (t - (lastWordAt.get(word) ?? -Infinity) < ERASE_TICK_INTERVAL_MS) return;
    lastWordAt.set(word, t);
    options.warn(word);
  };

  async function hasLateChat(): Promise<boolean> {
    const ended = endedForGoodAtSql("f");
    const row = await one(
      options.pool,
      `SELECT 1 FROM friendships f
       WHERE f.chat_erased_at IS NULL
         AND ${ended} < clock_timestamp() - interval '${ERASE_LATE_HOURS} hours'
       LIMIT 1`,
    );
    return Boolean(row);
  }

  async function dueCandidates(): Promise<Array<{ id: string; ended: string }>> {
    const ended = endedForGoodAtSql("f");
    // Emit UTC ISO-8601 with all six microsecond digits so DateStyle/TimeZone never changes the mark (F-T-052-780).
    const endedText = `to_char((${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    if (mark) {
      // Same (${ended}, f.id) comparison and ORDER BY collation so pairs sharing ended are never skipped or repeated (F-T-052-602/590).
      return (await options.pool.query<{ id: string; ended: string }>(
        `SELECT f.id, ${endedText} AS ended
         FROM friendships f
         WHERE f.chat_erased_at IS NULL
           AND ${dueForChatEraseSql("f")}
         ORDER BY CASE WHEN (${ended}, f.id) > ($1::timestamptz, $2::text) THEN 0 ELSE 1 END ASC, ${ended} ASC, f.id ASC
         LIMIT $3`,
        [mark.ended, mark.id, candidateLimit],
      )).rows;
    }
    return (await options.pool.query<{ id: string; ended: string }>(
      `SELECT f.id, ${endedText} AS ended
       FROM friendships f
       WHERE f.chat_erased_at IS NULL
         AND ${dueForChatEraseSql("f")}
       ORDER BY ${ended} ASC, f.id ASC
       LIMIT $1`,
      [candidateLimit],
    )).rows;
  }

  async function tick(): Promise<void> {
    if (stopped) return;
    try {
      const moved = await advanceLine(options.pool);
      if (moved.status === "erase_waits_for_clock") {
        emit("erase_waits_for_clock");
        if (options.mode === "chats") {
          try { if (await hasLateChat()) emit("erase_late"); } catch { emit("erase_failed"); }
        }
        return;
      }
    } catch {
      emit("erase_failed");
      return;
    }

    if (options.mode !== "chats" || stopped) return;

    try {
      if (await hasLateChat()) emit("erase_late");
    } catch {
      emit("erase_failed");
    }

    const started = now();
    let candidates: Array<{ id: string; ended: string }>;
    try {
      candidates = await dueCandidates();
    } catch {
      emit("erase_failed");
      return;
    }
    if (stopped || now() - started >= budgetMs) return;

    // Consume the one list for this minute pair by pair; each step rechecks eligibility itself (F-T-052-591/608).
    for (const candidate of candidates) {
      while (!stopped && now() - started < budgetMs) {
        try {
          const result = await eraseChatStep(options.pool, candidate.id);
          if (result.status === "erased" || result.status === "not_due") {
            mark = { ended: candidate.ended, id: candidate.id };
            break;
          }
          if (!stopped && now() - started < budgetMs) {
            await pause(CHAT_ERASE_PAUSE_MS);
          }
        } catch {
          emit("erase_failed");
          // A step that throws after the budget expires has still failed: move the mark so it does not stall the queue.
          mark = { ended: candidate.ended, id: candidate.id };
          break;
        }
      }
      if (stopped || now() - started >= budgetMs) break;
    }
  }

  function runTick(): Promise<void> {
    if (inFlight || stopped) return inFlight ?? Promise.resolve();
    inFlight = tick().finally(() => { inFlight = undefined; });
    return inFlight;
  }

  return {
    tick: runTick,
    start() {
      if (timer || stopped) return;
      timer = setInterval(() => { void runTick(); }, tickMs);
      timer.unref();
    },
    async close() {
      stopped = true;
      clearInterval(timer);
      timer = undefined;
      await inFlight;
    },
  };
}
