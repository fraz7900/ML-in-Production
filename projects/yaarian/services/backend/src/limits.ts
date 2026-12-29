import { createHash } from "node:crypto";
import { Redis } from "ioredis";

import { HttpError } from "./http.js";

const LIMITS = {
  register: 5, registerGlobal: 120, requests: 10, messages: 60, calls: 6, tokens: 20, reports: 10, events: 10,
  consentConfirm: 60, discovery: 30, profileReads: 120, sessionRenew: 10, talkRequests: 10, talkActions: 30, talkSettings: 30,
  accountStatus: 30, accountDeletion: 10, bioWrites: 20, uploads: 10,
  fileQuestions: 1_000, filesStranger: 100, filesFriend: 600, // T-056: `filesFriend` counts one's own files too
};
// Each limit counts over a minute, but for those named here.
const WINDOW_SECONDS: Partial<Record<keyof typeof LIMITS, number>> = { accountDeletion: 3_600, bioWrites: 3_600,
  fileQuestions: 3_600, filesStranger: 3_600, filesFriend: 3_600 };
const INCREMENT = `
local total = redis.call('INCR', KEYS[1])
if total == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return total
`;

export class RateLimiter {
  constructor(private readonly redis: Redis, private readonly prefix = "yaarian") {}

  async check(operation: keyof typeof LIMITS, subject: string): Promise<void> {
    const digest = createHash("sha256").update(subject).digest("hex");
    let count;
    try {
      count = await this.redis.eval(INCREMENT, 1, `${this.prefix}:limit:${operation}:${digest}`,
        WINDOW_SECONDS[operation] ?? 60);
    } catch {
      throw new HttpError(503, "internal");
    }
    if (typeof count !== "number") throw new HttpError(503, "internal");
    if (count > LIMITS[operation]) throw new HttpError(429, "rate_limited");
  }
}
