import assert from "node:assert/strict";

import { Client } from "pg";

import { buildApp, startServer } from "../services/backend/src/app.js";
import { isolatedStorage } from "./e2e-backend.js";

try {
  // The configuration module will be available after T-009 merges.
  const { readConfig } = await import(new URL("../services/backend/src/config.ts", import.meta.url).href);
  const namespace = process.env.REDIS_PREFIX ?? "";
  const storage = isolatedStorage(namespace);
  assert(process.env.DATABASE_URL === storage.DATABASE_URL && process.env.REDIS_URL === storage.REDIS_URL,
    "invalid e2e storage configuration");
  const config = readConfig(process.env);
  const admin = new Client({
    connectionString: new URL("/postgres", storage.DATABASE_URL).href,
    connectionTimeoutMillis: 2_500,
  });
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${namespace}"`);
  } finally {
    await admin.end();
  }
  const options = { config, redisPrefix: namespace, maintenance: true };
  const build: (opts: typeof options) => ReturnType<typeof buildApp> = buildApp;
  const app = build(options);
  await startServer(app, config.PORT);
  process.once("SIGTERM", () => { void app.close().catch(() => process.exit(1)); });
} catch {
  process.stderr.write("backend not available: isolated startup failed\n");
  process.exit(1);
}
