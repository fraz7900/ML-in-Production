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
export const MAX_FAILED_TRACKED = 5_000;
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
  maxFailedTracked?: number;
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
  const maxFailedTracked = options.maxFailedTracked ?? MAX_FAILED_TRACKED;

  const lastWordAt = new Map<EraseLogWord, number>();
  // Insertion-ordered set of failed pairs (oldest failure first, newest last), bounded to MAX_FAILED_TRACKED.
  const failedOrder = new Map<string, true>();
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;
  let stopped = false;

  const markFailed = (id: string) => {
    failedOrder.delete(id);
    failedOrder.set(id, true);
    if (failedOrder.size > maxFailedTracked) {
      const oldest = failedOrder.keys().next().value;
      if (oldest !== undefined) failedOrder.delete(oldest);
    }
  };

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

  async function dueCandidates(): Promise<string[]> {
    const ended = endedForGoodAtSql("f");
    // Rank failed pairs behind ALL never-failed pairs BEFORE LIMIT (F-T-052-602/590).
    return (await options.pool.query<{ id: string }>(
      `SELECT f.id
       FROM friendships f
       LEFT JOIN UNNEST($1::text[]) WITH ORDINALITY AS fail(id, ord) ON fail.id = f.id
       WHERE f.chat_erased_at IS NULL
         AND ${dueForChatEraseSql("f")}
       ORDER BY COALESCE(fail.ord, 0) ASC, ${ended} ASC, f.id ASC
       LIMIT $2`,
      [[...failedOrder.keys()], candidateLimit],
    )).rows.map((r) => r.id);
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
    let candidates: string[];
    try {
      candidates = await dueCandidates();
    } catch {
      emit("erase_failed");
      return;
    }
    if (stopped || now() - started >= budgetMs) return;

    // Consume the one list for this minute pair by pair; each step rechecks eligibility itself (F-T-052-591/608).
    for (const id of candidates) {
      while (!stopped && now() - started < budgetMs) {
        try {
          const result = await eraseChatStep(options.pool, id);
          if (result.status === "erased" || result.status === "not_due") {
            failedOrder.delete(id);
            break;
          }
          if (!stopped && now() - started < budgetMs) {
            await pause(CHAT_ERASE_PAUSE_MS);
          }
        } catch {
          emit("erase_failed");
          markFailed(id);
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
