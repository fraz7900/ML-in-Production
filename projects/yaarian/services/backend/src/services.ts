import type { CallRefusalReason } from "@yaarian/shared";
import type { Pool } from "pg";

import type { Config } from "./config.js";
import type { NoticeQueue } from "./consent/notice.js";
import type { Delivery } from "./delivery.js";
import type { OccupancyCode } from "./logging.js";
import type { Media } from "./rooms/media.js";
import type { Occupancy } from "./rooms/occupancy.js";
import type { RateLimiter } from "./limits.js";

export interface Services {
  pool: Pool;
  config: Config;
  delivery: Delivery;
  rate: RateLimiter;
  media: Media;
  // The pair notice job queue (T-029 S2b). buildApp always sets it; it is optional only so that test doubles need not.
  notice?: NoticeQueue;
  warnRoomCleanup(): void;
  // The first room close after a stored block threw (T-041 S5h); optional only so that test doubles need not.
  warnBlockRoomClose?(): void;
  warnUnfriendRoomClose?(): void;
  // The sweep of the two after a yes threw (T-041 S6c1); the timer's sweep comes again. Optional in the same way.
  warnTalkSweep?(): void;
  // The fixed-code `join_refused` line of a refused practice join (F-T-041-703). buildApp always sets it; it is optional
  // only so that test doubles need not.
  warnJoinRefused?(reason: CallRefusalReason): void;
  // The fixed-code `attendance_unwritten` alert (T-041 S4c); optional in the same way.
  warnAttendanceUnwritten?(): void;
  // The fixed-code `livekit_removal_unpersisted` alert with an aggregate count (join-check design R10). buildApp always
  // sets it; it is optional only so that test doubles need not.
  warnUnpersistedRemoval?(count: number): void;
  // The abandoned-call loop (T-041 S4d); set only while CALL_OCCUPANCY_ENABLED is on.
  occupancy?: Occupancy;
  // The fixed codes of that loop: failed, recovered, slow, slow over. Optional only so that test doubles need not.
  warnOccupancy?(code: OccupancyCode): void;
}
