import assert from "node:assert/strict";

import { buildApp, startServer } from "../services/backend/src/app.js";
import { readConfig } from "../services/backend/src/config.js";
import { isolatedStorage } from "./e2e-backend.js";

try {
  const namespace = process.env.REDIS_PREFIX ?? "";
  const storage = isolatedStorage(namespace);
  assert(process.env.DATABASE_URL === storage.DATABASE_URL && process.env.REDIS_URL === storage.REDIS_URL,
    "invalid e2e storage configuration");
  const config = readConfig(process.env);
  const app = buildApp({ config, redisPrefix: namespace, maintenance: true });
  await startServer(app, config.PORT);
  process.once("SIGTERM", () => { void app.close().catch(() => process.exit(1)); });
} catch {
  process.stderr.write("backend not available: isolated startup failed\n");
  process.exit(1);
}
