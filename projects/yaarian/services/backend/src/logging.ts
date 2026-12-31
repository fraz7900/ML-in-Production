import { randomBytes } from "node:crypto";

import { CallRefusalReason, TalkRefusalCode } from "@yaarian/shared";
import pino from "pino";

import { ERROR_CODES } from "./http.js";

// Single source of truth for erasing loop words (T-052 F6b, F-T-052-586/599).
export const ERASE_LOG_WORDS = ["erase_failed", "erase_waits_for_clock", "erase_late", "erase_waits_for_room"] as const;
export type EraseLogWord = (typeof ERASE_LOG_WORDS)[number];

// `call_must_end_failed` is the loop of calls/must-end.ts, which would otherwise log every 3 s while the database is away.
export const NOTICE_CODES = [
  "notice_dropped", "notice_job_failed", "notice_sweep_failed", "call_must_end_failed",
  "block_room_close_failed", "unfriend_room_close_failed",
  // The two sweeps of each second (T-041 S6b1).
  "ring_sweep_failed", "talk_sweep_failed",
  // A talk request that ended without its event (F-T-041-2027, 2041).
  "talk_event_failed", "talk_delete_failed",
  // A friend request that ended without its event (F-T-053-288).
  "friend_event_failed",
  // Small cleaning of expired erasure hashes and invitation codes (T-052 F4).
  "small_clean_failed",
  // Its file step (T-056 A4): it failed, or a file has been due for more than a day.
  "file_clean_failed", "files_clean_late",
  // Erasing loop fixed words (T-052 F6/F6b).
  ...ERASE_LOG_WORDS,
  // The file store's total limit is reached, or nearly (T-056). The store and the receiver of uploads say them.
  "files_full", "files_nearly_full",
] as const;
export type NoticeCode = (typeof NOTICE_CODES)[number];

const methods = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
const errorCodes = new Set<string>([...ERROR_CODES, ...CallRefusalReason.options, ...NOTICE_CODES,
  "room_cleanup_stuck", "delivery_dropped",
  "call_occupancy_failed", "call_occupancy_recovered", "call_occupancy_slow", "call_occupancy_slow_over",
  "join_refused", "attendance_unwritten",
  "not_ready", "ready_again", "livekit_removal_unpersisted", "livekit_event_stale", "livekit_event_malformed", "livekit_inbox_unavailable", "livekit_event_ignored", "livekit_check_failed",
  ...TalkRefusalCode.options, "talk_insert_met_row", "database_pool_full", "database_no_answer"]);
export type WebhookCount = "livekit_event_stale" | "livekit_event_malformed" | "livekit_inbox_unavailable"
  | "livekit_event_ignored" | "livekit_check_failed";

export type OccupancyCode = "call_occupancy_failed" | "call_occupancy_recovered"
  | "call_occupancy_slow" | "call_occupancy_slow_over";
// A flood of drops or job failures logs once per interval per code (F-T-029-1591).
export const NOTICE_WARN_INTERVAL_MS = 60_000;

type Entry = { method?: string; route?: string; status?: number; duration?: number; error?: string; count?: number; reason?: string };
const refusalReasons = new Set<string>(CallRefusalReason.options);

export function createLogging(write: (line: string) => void) {
  const routes = new Set<string>(["unknown"]);
  const lastNoticeWarning = new Map<NoticeCode, number>();
  const key = `safe_${randomBytes(18).toString("hex")}`;
  const logger = pino({
    base: null,
    serializers: {
      req: () => undefined, res: () => undefined, err: () => undefined, error: () => undefined,
    },
  }, {
    write(line: string) {
      try {
        const raw = JSON.parse(line) as Record<string, unknown>;
        const entry = raw[key] as Entry | undefined;
        if (!entry) {
          // Framework errors, including errors after send(), can carry arbitrary request data.
          if (typeof raw.level === "number" && raw.level >= 40) write('{"error":"internal"}\n');
          return;
        }
        const clean: Entry = {};
        if (entry.method && methods.has(entry.method)) clean.method = entry.method;
        if (entry.route && routes.has(entry.route)) clean.route = entry.route;
        if (entry.status !== undefined && Number.isInteger(entry.status) && entry.status >= 100 && entry.status <= 599) {
          clean.status = entry.status;
        }
        if (entry.duration !== undefined && Number.isFinite(entry.duration) && entry.duration >= 0) {
          clean.duration = Math.round(entry.duration * 100) / 100;
        }
        if (entry.error && errorCodes.has(entry.error)) clean.error = entry.error;
        if (clean.error === "livekit_removal_unpersisted" && entry.count !== undefined && Number.isSafeInteger(entry.count)) {
          clean.count = entry.count;
        }
        if (clean.error === "join_refused" && entry.reason !== undefined && refusalReasons.has(entry.reason)) {
          clean.reason = entry.reason;
        }
        if (Object.keys(clean).length) write(`${JSON.stringify(clean)}\n`);
      } catch {
        // A malformed record cannot be forwarded verbatim.
      }
    },
  });

  return {
    logger, routes,
    request(entry: Entry) { logger.info({ [key]: entry }); },
    warnDeliveryDropped() { logger.warn({ [key]: { error: "delivery_dropped" } }); },
    /** Fixed code only: never an account, handle or pair id. At most one line per code per NOTICE_WARN_INTERVAL_MS. */
    warnNotice(code: NoticeCode) {
      const now = performance.now();
      const last = lastNoticeWarning.get(code);
      if (last !== undefined && now - last < NOTICE_WARN_INTERVAL_MS) return;
      lastNoticeWarning.set(code, now);
      logger.warn({ [key]: { error: code } });
    },
    /** When /readyz changes its answer; a good look logs nothing. */
    warnReady(ready: boolean) { logger.warn({ [key]: { error: ready ? "ready_again" : "not_ready" } }); },
    warnRoomCleanup() { logger.warn({ [key]: { error: "room_cleanup_stuck" } }); },
    warnAttendanceUnwritten() { logger.warn({ [key]: { error: "attendance_unwritten" } }); },
    /** Fixed code and fixed reason only: never a call, account, handle or language. */
    warnJoinRefused(reason: CallRefusalReason) { logger.warn({ [key]: { error: "join_refused", reason } }); },
    warnOccupancy(code: OccupancyCode) { logger.warn({ [key]: { error: code } }); },
    warnUnpersistedRemoval(count: number) { logger.warn({ [key]: { error: "livekit_removal_unpersisted", count } }); },
    warnWebhook(code: WebhookCount) { logger.warn({ [key]: { error: code } }); },
  };
}
