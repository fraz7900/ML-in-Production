import {
  CALL_RING_TIMEOUT_SECONDS, ClientVersion, DEFAULT_WARMUP_POLICY, MAX_CALL_RING_TIMEOUT_SECONDS,
  liveKitServerUrlSchema, MAX_PRACTICE_CALL_MINUTES, MAX_TALK_REQUEST_TTL_SECONDS, PRACTICE_CALL_MINUTES, TALK_REQUEST_TTL_SECONDS,
} from "@yaarian/shared";
import { z } from "zod";

export const DAY_MS = 86_400_000;
// D-181: one socket-authorization slot per recipient account, separate from the DB_VIEWER_SLOTS REST slots.
export const SOCKET_AUTHORIZATION_SLOTS = 1;
// F-T-030-921: foreground connections that stay free beyond one account's slots and the pre-auth pool.
export const FOREGROUND_ADMISSION_MARGIN = 2;
const DB_CONNECTION_RESERVE = 10;
// The readiness check has a pool of its own (ready.ts), outside the four that are set here (F-T-051-371).
export const READY_POOL_SIZE = 1;
// And so has the staff command (staff/main.ts), a second process beside the server; one of it at a time is counted.
export const STAFF_POOL_SIZE = 2;
// The pool of the file store (T-056), which the server has only while FILES is on (app.ts).
export const FILES_POOL_SIZE = 3;
export const DEFAULT_WEBHOOK_PORT = 3001;

type PoolSettings = Record<"DB_FOREGROUND_POOL_SIZE" | "DB_MAINTENANCE_POOL_SIZE" | "DB_DELIVERY_POOL_SIZE"
  | "DB_PRE_AUTH_POOL_SIZE", number> & { FILES: "off" | "on" };

// The least DB_MAX_CONNECTIONS that fits: the server's pools, the staff command's and the reserve.
export const connectionsNeeded = (config: PoolSettings): number => config.DB_FOREGROUND_POOL_SIZE +
  config.DB_MAINTENANCE_POOL_SIZE + config.DB_DELIVERY_POOL_SIZE + config.DB_PRE_AUTH_POOL_SIZE + READY_POOL_SIZE +
  STAFF_POOL_SIZE + (config.FILES === "on" ? FILES_POOL_SIZE : 0) + DB_CONNECTION_RESERVE;
export class DeployEnvRequired extends Error {
  constructor() { super("deploy_env_required"); }
}

const urlWithProtocol = (protocols: string[]) => z.url().refine((url) => protocols.includes(new URL(url).protocol));
const integer = (min: number, max = Number.MAX_SAFE_INTEGER) => z.coerce.number().int().min(min).max(max);
// The text itself is digits from 1: as a number, 0.99999999999999999 is 1 (F-T-056-260).
const wholeFromOne = () => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.number().int());
const flag = () => z.enum(["true", "false"]).default("false").transform((value) => value === "true");

// T-041 S4d (design section 7): becomes true, in this one line, when the logged test with a real LiveKit has passed
// (D-302). Until then staging and production refuse the loop; from then on they require it.
const OCCUPANCY_PROVEN: boolean = false;

// The second argument exists for the start-rule test.
export function readConfig(env: NodeJS.ProcessEnv = process.env, occupancyProven = OCCUPANCY_PROVEN) {
  const deployments = z.enum(["development", "test", "staging", "production"]);
  if (env.DEPLOY_ENV === undefined && env.NODE_ENV !== "test") throw new DeployEnvRequired();
  const DEPLOY_ENV = deployments.parse(env.DEPLOY_ENV ?? "test");
  const allowLocalDev = DEPLOY_ENV === "development" || DEPLOY_ENV === "test";
  const database = urlWithProtocol(["postgres:", "postgresql:"]);
  const redis = urlWithProtocol(["redis:", "rediss:"]);
  const liveKit = liveKitServerUrlSchema({ allowLocalDev });
  // `<...>` is how the README writes a value still to be filled in. It is public, so it is never a key (F-T-051-283).
  // Also refuse the README block's own placeholders when quoted or followed by a comment (F-T-051-401).
  const readmePlaceholders = ["<random, 32 characters or more>", "<any word>"];
  const secret = (min: number) => z.string().min(min)
    .refine((value) => !/^\s*<.*>\s*$/.test(value) && !readmePlaceholders.some((text) => value.includes(text)));
  const key = secret(1);
  const cursorKey = secret(32);
  const values = z.object({
    DATABASE_URL: allowLocalDev ? database.default("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian") : database, // pragma: allowlist secret
    DB_MAX_CONNECTIONS: integer(1).default(100),
    DB_FOREGROUND_POOL_SIZE: integer(1).default(10),
    DB_MAINTENANCE_POOL_SIZE: integer(1).default(3),
    // Standard push eligibility has up to four in-flight jobs, leaving two connections of headroom.
    DB_DELIVERY_POOL_SIZE: integer(1).default(6),
    // One connection stays checked out for session revocation notifications.
    DB_PRE_AUTH_POOL_SIZE: integer(2).default(3),
    DB_VIEWER_SLOTS: integer(1).default(2),
    REDIS_URL: allowLocalDev ? redis.default("redis://127.0.0.1:6379") : redis,
    LIVEKIT_URL: allowLocalDev ? liveKit.prefault("ws://localhost:7880") : liveKit,
    LIVEKIT_API_KEY: allowLocalDev ? key.default("devkey") : key,
    LIVEKIT_API_SECRET: allowLocalDev ? key.default("secret") : secret(32), // pragma: allowlist secret
    CALL_RING_TIMEOUT_SECONDS: integer(1, MAX_CALL_RING_TIMEOUT_SECONDS).default(CALL_RING_TIMEOUT_SECONDS),
    CALL_MAX_DURATION_MINUTES: integer(1, 525_600).default(120),
    LIVEKIT_TOKEN_TTL_SECONDS: integer(1, 60).default(60),
    ROOM_CLEANUP_ALERT_ATTEMPTS: integer(1).default(5),
    ROOM_CLEANUP_ALERT_AGE_SECONDS: integer(1).default(60),
    // Join check lock wait (design 2): 2 x the 2 s RPC timeout + 1 s, because a live-call lock holder may hold the lock across one probe.
    JOIN_CHECK_LOCK_WAIT_MS: integer(1, 60_000).default(5_000),
    // Inventory sweep (design 4.5). Off by default; staging and production refuse it for M1 (D-188, refine below).
    LIVEKIT_SWEEP_ENABLED: flag(),
    // Ends a call with fewer than two people for 30 s (rooms/occupancy.ts). Off by default; see OCCUPANCY_PROVEN.
    CALL_OCCUPANCY_ENABLED: flag(),
    // Internal webhook listener (design 1) and room scope (design 5). Staging and production require the webhook on and
    // the exclusive scope (refine below); an absent flag counts as disabled.
    LIVEKIT_WEBHOOK_ENABLED: flag(),
    LIVEKIT_ROOM_SCOPE: z.enum(["own_calls", "exclusive"]).default("own_calls"),
    LIVEKIT_WEBHOOK_PORT: integer(0, 65535).default(DEFAULT_WEBHOOK_PORT),
    LIVEKIT_INVENTORY_INTERVAL_SECONDS: integer(1, 3_600).default(15),
    LIVEKIT_INVENTORY_ROOMS_PER_PASS: integer(1, 1_000).default(50),
    DISCOVERY_CURSOR_SECRET: allowLocalDev ? cursorKey.default("yaarian-local-cursor-signing-only") : cursorKey, // pragma: allowlist secret
    // The consent era authority (T-030 slice 5b, D-180): raised by the operator at every restore, never reused.
    CONSENT_ERA: allowLocalDev ? integer(1).default(1) : integer(1),
    // The v3 consent routes and the yaarian.v3 socket protocol (T-030 slice 6, D-182). Off by default and refused outside
    // development and test until the section 11.5 item 4 cutover: the legacy routes stay the only writer until then.
    CONSENT_V3_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
    WARMUP_MIN_MESSAGES_EACH: integer(0).default(DEFAULT_WARMUP_POLICY.minMessagesEach),
    WARMUP_MIN_AGE_HOURS: integer(0).default(DEFAULT_WARMUP_POLICY.minAgeHours),
    REPORT_RETENTION_DAYS: integer(1, 365_000).default(30),
    // Requests to talk (T-041 S6, design section 5). The numbers are assumptions. The first two count over 24 hours.
    TALK_REQUESTS_PER_DAY: integer(1, 1_000).default(20),
    TALK_REQUESTS_PER_PERSON_PER_DAY: integer(1, 100).default(2),
    TALK_OPEN_FOR_RECIPIENT: integer(1, 100).default(5),
    // Requests that one person is shown in 24 hours; beyond it they are held.
    TALK_SHOWN_PER_RECIPIENT_PER_DAY: integer(1, 1_000).default(30),
    TALK_REQUEST_TTL_SECONDS: integer(1, MAX_TALK_REQUEST_TTL_SECONDS).default(TALK_REQUEST_TTL_SECONDS),
    PRACTICE_CALL_MINUTES: integer(1, MAX_PRACTICE_CALL_MINUTES).default(PRACTICE_CALL_MINUTES),
    // Ended requests without a call are deleted after this. Never under 24: the daily limits and the repeat of a create
    // count on that long. The user chose 24 (D-470); a ceiling above 48 would be a new decision of theirs.
    TALK_REQUEST_RETENTION_HOURS: integer(24, 48).default(24),
    // Whether a new phone needs an invitation code (T-051 H10). Staging and production must say it (see below).
    INVITATION_REQUIRED: z.enum(["true", "false"]).optional(),
    // Whether friends can call (T-051 J2a). Off: no new call, no accept, no room, no token, and the loop ends what still
    // runs. Staging and production must say it (see below).
    FRIEND_CALLS_ENABLED: z.enum(["true", "false"]).optional(),
    // T-052 F6: whether the erasing loop deletes ended chats. Staging and production must say it; `all` is not built yet.
    ERASING: z.enum(["off", "chats", "all"]).optional(),
    // T-056: the file store and its two limits. Not built yet, so `on` never starts (below).
    FILES: z.enum(["off", "on"]).default("off"),
    FILES_MAX_TOTAL_MB: wholeFromOne().optional(),
    FILES_MAX_EVIDENCE_MB: wholeFromOne().optional(),
    // An app older than this gets 403 `client_too_old` (client-version.ts, T-051). Absent: no app is refused.
    MIN_CLIENT_VERSION: ClientVersion.optional(),
    PORT: integer(0, 65535).default(3000),
  }).superRefine((config, context) => {
    // The listener reserves its port only when it is enabled (F-T-019-2302).
    if (config.LIVEKIT_WEBHOOK_ENABLED && config.PORT !== 0 && config.PORT === config.LIVEKIT_WEBHOOK_PORT) {
      context.addIssue({ code: "custom", path: ["LIVEKIT_WEBHOOK_PORT"], message: "livekit_webhook_port_conflict" });
    }
    if (allowLocalDev) return;
    // D-188: outside development and test the webhook and the exclusive scope are required and the sweep is refused.
    if (!config.LIVEKIT_WEBHOOK_ENABLED) {
      context.addIssue({ code: "custom", path: ["LIVEKIT_WEBHOOK_ENABLED"], message: "livekit_webhook_required" });
    }
    if (config.LIVEKIT_WEBHOOK_PORT === 0) {
      context.addIssue({ code: "custom", path: ["LIVEKIT_WEBHOOK_PORT"], message: "livekit_webhook_port_required" });
    }
    if (config.LIVEKIT_ROOM_SCOPE !== "exclusive") {
      context.addIssue({ code: "custom", path: ["LIVEKIT_ROOM_SCOPE"], message: "livekit_scope_exclusive_required" });
    }
    if (config.LIVEKIT_SWEEP_ENABLED) {
      context.addIssue({ code: "custom", path: ["LIVEKIT_SWEEP_ENABLED"], message: "livekit_sweep_forbidden" });
    }
    if (config.CALL_OCCUPANCY_ENABLED !== occupancyProven) {
      context.addIssue({ code: "custom", path: ["CALL_OCCUPANCY_ENABLED"],
        message: occupancyProven ? "call_occupancy_required" : "call_occupancy_unproven" });
    }
  }).refine((config) => connectionsNeeded(config) <= config.DB_MAX_CONNECTIONS,
  { path: ["DB_MAX_CONNECTIONS"], message: `Pool sizes must leave ${DB_CONNECTION_RESERVE} Postgres connections in reserve` })
    .refine((config) => config.DB_VIEWER_SLOTS + SOCKET_AUTHORIZATION_SLOTS + config.DB_PRE_AUTH_POOL_SIZE +
      FOREGROUND_ADMISSION_MARGIN <= config.DB_FOREGROUND_POOL_SIZE,
    { path: ["DB_VIEWER_SLOTS"], message: `Viewer slots, the socket-authorization slot and pre-auth capacity must leave a margin of ${FOREGROUND_ADMISSION_MARGIN} in the foreground pool` }).parse(env);
  if (values.CONSENT_V3_ENABLED && !allowLocalDev) throw new Error("consent_v3_not_allowed");

  // Unsaid, the gate is shut outside development and test, and the executable refuses to start (index.ts).
  const said = values.INVITATION_REQUIRED;
  // Unsaid, friends can call in development and test only.
  const calls = values.FRIEND_CALLS_ENABLED;
  // Unsaid, erasing stays off; `all` is not built yet and is refused everywhere.
  const erasing = values.ERASING;
  if (erasing === "all") throw Object.assign(new Error("erasing_all_not_built"), { startupCode: "erasing_all_not_built" });
  // A missing limit is said first; with both there, the store itself is still missing.
  if (values.FILES === "on") {
    const code = values.FILES_MAX_TOTAL_MB === undefined || values.FILES_MAX_EVIDENCE_MB === undefined
      ? "files_limit_setting_required" : "files_not_built";
    throw Object.assign(new Error(code), { startupCode: code });
  }
  return { ...values, INVITATION_REQUIRED: said === undefined ? !allowLocalDev : said === "true",
    FRIEND_CALLS_ENABLED: calls === undefined ? allowLocalDev : calls === "true",
    ERASING: (erasing ?? "off") as "off" | "chats" | "all",
    erasingSettingMissing: erasing === undefined && !allowLocalDev,
    friendCallsSettingMissing: calls === undefined && !allowLocalDev,
    // Friend calls on, with a host that by its name (.invalid) never exists: every call would fail (F-T-051-391).
    friendCallsWithoutLiveKit: calls === "true" && !allowLocalDev && /\.invalid\.?$/i.test(new URL(values.LIVEKIT_URL).hostname),
    invitationSettingMissing: said === undefined && !allowLocalDev, DEPLOY_ENV, allowLocalDev, warmup: {
    minMessagesEach: values.WARMUP_MIN_MESSAGES_EACH,
    minAgeHours: values.WARMUP_MIN_AGE_HOURS,
  } };
}

export type Config = ReturnType<typeof readConfig>;

// The image sets YAARIAN_COMMIT at its build. Nothing but a full commit id is ever printed.
export const commitOf = (value: string | undefined): string => /^[0-9a-f]{40}$/.test(value ?? "") ? value! : "unknown";

// Settings the server starts with but that are probably a mistake; the start logs one fixed word for each (index.ts).
export function startWarnings(config: Config): string[] {
  const warnings: string[] = [];
  // Nobody is ever too old: a tester's app cannot be told to update.
  if (!config.allowLocalDev && config.MIN_CLIENT_VERSION === undefined) warnings.push("min_client_version_unset");
  // No join is checked, so nobody is removed who may not be in a room.
  if (config.FRIEND_CALLS_ENABLED && !config.LIVEKIT_WEBHOOK_ENABLED) warnings.push("friend_calls_without_webhook");
  return warnings;
}
