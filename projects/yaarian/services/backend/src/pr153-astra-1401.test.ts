// F-T-029-1401. Copy into services/backend/src and run with vitest.
import { expect, it } from "vitest";
import { readConfig } from "./config.js";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests).each(["WARMUP_MIN_MESSAGES_EACH", "WARMUP_MIN_AGE_HOURS"])(
  "chat accepts a valid %s above the int4 ceiling", async key => {
    const { warmup } = readConfig({ ...process.env, [key]: "2147483648" });
    const suite = await isolatedDatabase();
    const s = new PairLockScenario(suite, { warmup });
    try {
      const [a, b] = await s.users(2);
      const id = await s.befriend(a!, b!);
      expect((await s.chat(id, a!)).statusCode).toBe(201);
    } finally {
      await s.finish();
      await suite.close();
    }
  }, 30000);
