// T-052 F6: the background loop that advances `erase_line` (in all modes), erases due chats when ERASING=chats, and does
// every erasing step when ERASING=all (S6b1; the start still refuses `all`).
// Emits only fixed words (`erase_failed`, `erase_waits_for_clock`, `erase_late`, `erase_waits_for_room`), each at most
// once a minute, with no id and no number.
import type { Pool } from "pg";

import { one } from "../../db.js";
import type { EraseLogWord } from "../../logging.js";
import { allQueues, allTroubles } from "./all-queues.js";
import { CHAT_ERASE_PAUSE_MS, eraseChatStep } from "./chat-step.js";
import { dueForChatEraseSql, endableChatSql, endedForGoodAtSql } from "./ended.js";
import { advanceLine } from "./line.js";
import { createMinute, type EraseQueue, type Mark } from "./queue.js";

export type { EraseLogWord };

export const ERASE_TICK_INTERVAL_MS = 60_000;
export const ERASE_MINUTE_BUDGET_MS = 10_000;
export const ERASE_LATE_HOURS = 60;
const CANDIDATE_LIMIT = 500;

export interface EraseLoopOptions {
  pool: Pool;
  mode: "off" | "chats" | "all";
  /** The consent era this process serves (CONSENT_ERA); the mode `all` needs it. */
  consentEra?: number;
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
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;
  let stopped = false;

  const emit = (word: EraseLogWord) => {
    const t = now();
    if (t - (lastWordAt.get(word) ?? -Infinity) < ERASE_TICK_INTERVAL_MS) return;
    lastWordAt.set(word, t);
    options.warn(word);
  };
  const failed = () => emit("erase_failed");

  // The chats keep the first place, and one pair's chat is finished before the next one's: their promise is the shortest.
  const chats: EraseQueue = {
    drain: true,
    list: dueCandidates,
    step: async (id) => {
      const { status } = await eraseChatStep(options.pool, id);
      return status === "erased" ? "did" : status === "not_due" ? "idle" : "more";
    },
  };
  // Without an era no consent step runs through: it then fails, and says so.
  const queues = options.mode !== "all" ? [chats] : [chats,
    ...allQueues(options.pool, { consentEra: options.consentEra ?? 0, limit: candidateLimit, failed })];
  const minute = createMinute(queues, { now, pause: () => pause(CHAT_ERASE_PAUSE_MS), stopped: () => stopped, failed,
    turnMs: budgetMs / queues.length, everyKind: options.mode === "all" });

  // In the mode `all` the pairs are narrowed first: the same answer, without four look-ups for every pair there is.
  const narrow = options.mode === "all" ? ` AND ${endableChatSql("f")}` : "";
  async function hasLateChat(): Promise<boolean> {
    const ended = endedForGoodAtSql("f");
    const row = await one(
      options.pool,
      `SELECT 1 FROM friendships f
       WHERE f.chat_erased_at IS NULL${narrow}
         AND ${ended} < clock_timestamp() - interval '${ERASE_LATE_HOURS} hours'
       LIMIT 1`,
    );
    return Boolean(row);
  }

  const troubles = options.mode === "all" ? allTroubles(ERASE_LATE_HOURS) : [];
  // Each question on its own: one that fails does not hide the others.
  async function lookForTroubles(): Promise<void> {
    try { if (await hasLateChat()) emit("erase_late"); } catch { emit("erase_failed"); }
    for (const [word, sql] of troubles) {
      try { if (await one(options.pool, `SELECT 1 WHERE ${sql}`)) emit(word); } catch { emit("erase_failed"); }
    }
  }

  async function dueCandidates(mark: Mark | undefined): Promise<Mark[]> {
    const ended = endedForGoodAtSql("f");
    // Emit UTC ISO-8601 with all six microsecond digits so DateStyle/TimeZone never changes the mark (F-T-052-780).
    const endedText = `to_char((${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    if (mark) {
      // Same (${ended}, f.id) comparison and ORDER BY collation so pairs sharing ended are never skipped or repeated (F-T-052-602/590).
      return (await options.pool.query<{ id: string; ended: string }>(
        `SELECT f.id, ${endedText} AS ended
         FROM friendships f
         WHERE f.chat_erased_at IS NULL${narrow}
           AND ${dueForChatEraseSql("f")}
         ORDER BY CASE WHEN (${ended}, f.id) > ($1::timestamptz, $2::text) THEN 0 ELSE 1 END ASC, ${ended} ASC, f.id ASC
         LIMIT $3`,
        [mark.ended, mark.id, candidateLimit],
      )).rows;
    }
    return (await options.pool.query<{ id: string; ended: string }>(
      `SELECT f.id, ${endedText} AS ended
       FROM friendships f
       WHERE f.chat_erased_at IS NULL${narrow}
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
        if (options.mode !== "off") await lookForTroubles();
        return;
      }
    } catch {
      emit("erase_failed");
      return;
    }

    if (options.mode === "off" || stopped) return;

    await lookForTroubles();

    await minute(now() + budgetMs);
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
