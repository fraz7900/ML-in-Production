import {
  CALL_RING_TIMEOUT_SECONDS, DEFAULT_WARMUP_POLICY, MAX_CALL_RING_TIMEOUT_SECONDS,
  liveKitServerUrlSchema,
} from "@yaarian/shared";
import { z } from "zod";

export const DAY_MS = 86_400_000;

const urlWithProtocol = (protocols: string[]) => z.url().refine((url) => protocols.includes(new URL(url).protocol));
const integer = (min: number, max = Number.MAX_SAFE_INTEGER) => z.coerce.number().int().min(min).max(max);

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const allowLocalDev = env.NODE_ENV !== "production";
  const database = urlWithProtocol(["postgres:", "postgresql:"]);
  const redis = urlWithProtocol(["redis:", "rediss:"]);
  const liveKit = liveKitServerUrlSchema({ allowLocalDev });
  const key = z.string().min(1);
  const values = z.object({
    DATABASE_URL: allowLocalDev ? database.default("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian") : database, // pragma: allowlist secret
    REDIS_URL: allowLocalDev ? redis.default("redis://127.0.0.1:6379") : redis,
    LIVEKIT_URL: allowLocalDev ? liveKit.prefault("ws://localhost:7880") : liveKit,
    LIVEKIT_API_KEY: allowLocalDev ? key.default("devkey") : key,
    LIVEKIT_API_SECRET: allowLocalDev ? key.default("secret") : key.min(32), // pragma: allowlist secret
    CALL_RING_TIMEOUT_SECONDS: integer(1, MAX_CALL_RING_TIMEOUT_SECONDS).default(CALL_RING_TIMEOUT_SECONDS),
    WARMUP_MIN_MESSAGES_EACH: integer(0).default(DEFAULT_WARMUP_POLICY.minMessagesEach),
    WARMUP_MIN_AGE_HOURS: integer(0).default(DEFAULT_WARMUP_POLICY.minAgeHours),
    REPORT_RETENTION_DAYS: integer(1, 365_000).default(30),
    PORT: integer(0, 65535).default(3000),
  }).parse(env);

  return { ...values, allowLocalDev, warmup: {
    minMessagesEach: values.WARMUP_MIN_MESSAGES_EACH,
    minAgeHours: values.WARMUP_MIN_AGE_HOURS,
  } };
}

export type Config = ReturnType<typeof readConfig>;
