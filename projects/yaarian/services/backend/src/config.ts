import {
  CALL_RING_TIMEOUT_SECONDS, DEFAULT_WARMUP_POLICY, MAX_CALL_RING_TIMEOUT_SECONDS,
  liveKitServerUrlSchema,
} from "@yaarian/shared";
import { z } from "zod";

export const DAY_MS = 86_400_000;
export class DeployEnvRequired extends Error {
  constructor() { super("deploy_env_required"); }
}

const urlWithProtocol = (protocols: string[]) => z.url().refine((url) => protocols.includes(new URL(url).protocol));
const integer = (min: number, max = Number.MAX_SAFE_INTEGER) => z.coerce.number().int().min(min).max(max);

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const deployments = z.enum(["development", "test", "staging", "production"]);
  if (env.DEPLOY_ENV === undefined && env.NODE_ENV !== "test") throw new DeployEnvRequired();
  const DEPLOY_ENV = deployments.parse(env.DEPLOY_ENV ?? "test");
  const allowLocalDev = DEPLOY_ENV === "development" || DEPLOY_ENV === "test";
  const database = urlWithProtocol(["postgres:", "postgresql:"]);
  const redis = urlWithProtocol(["redis:", "rediss:"]);
  const liveKit = liveKitServerUrlSchema({ allowLocalDev });
  const key = z.string().min(1);
  const cursorKey = z.string().min(32);
  const values = z.object({
    DATABASE_URL: allowLocalDev ? database.default("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian") : database, // pragma: allowlist secret
    REDIS_URL: allowLocalDev ? redis.default("redis://127.0.0.1:6379") : redis,
    LIVEKIT_URL: allowLocalDev ? liveKit.prefault("ws://localhost:7880") : liveKit,
    LIVEKIT_API_KEY: allowLocalDev ? key.default("devkey") : key,
    LIVEKIT_API_SECRET: allowLocalDev ? key.default("secret") : key.min(32), // pragma: allowlist secret
    CALL_RING_TIMEOUT_SECONDS: integer(1, MAX_CALL_RING_TIMEOUT_SECONDS).default(CALL_RING_TIMEOUT_SECONDS),
    CALL_MAX_DURATION_MINUTES: integer(1, 525_600).default(120),
    LIVEKIT_TOKEN_TTL_SECONDS: integer(1, 60).default(60),
    ROOM_CLEANUP_ALERT_ATTEMPTS: integer(1).default(5),
    ROOM_CLEANUP_ALERT_AGE_SECONDS: integer(1).default(60),
    // Join check lock wait (design 2): 2 x the 2 s RPC timeout + 1 s, because a live-call lock holder may hold the lock across one probe.
    JOIN_CHECK_LOCK_WAIT_MS: integer(1, 60_000).default(5_000),
    // Inventory sweep (design 4.5). Off by default; the staging/production startup rule is T-019.1g.
    LIVEKIT_SWEEP_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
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
    PORT: integer(0, 65535).default(3000),
  }).parse(env);
  if (values.CONSENT_V3_ENABLED && !allowLocalDev) throw new Error("consent_v3_not_allowed");

  return { ...values, DEPLOY_ENV, allowLocalDev, warmup: {
    minMessagesEach: values.WARMUP_MIN_MESSAGES_EACH,
    minAgeHours: values.WARMUP_MIN_AGE_HOURS,
  } };
}

export type Config = ReturnType<typeof readConfig>;
