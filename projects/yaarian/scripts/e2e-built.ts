// Friends, chat, calls and blocks against the BUILT server, started with node alone, on a database of its own.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { Client } from "pg";

import { runThenStop, stopServer, type Exit } from "./e2e-stop.js";

const database = `yaarian_built_${randomBytes(12).toString("hex")}`;
const databaseUrl = (name: string) =>
  `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${name}`; // pragma: allowlist secret

const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const address = probe.address();
assert(address !== null && typeof address !== "string");
probe.close();

const settings = {
  DEPLOY_ENV: "development",
  DATABASE_URL: databaseUrl(database),
  REDIS_URL: "redis://127.0.0.1:6379/9", // apart from a developer's own server
  LIVEKIT_URL: "ws://localhost:7880",
  PORT: String(address.port),
  WARMUP_MIN_MESSAGES_EACH: "2",
  CALL_RING_TIMEOUT_SECONDS: "2",
};

const admin = new Client({ connectionString: databaseUrl("postgres"), connectionTimeoutMillis: 2_500 });
await admin.connect();
try {
  await admin.query(`CREATE DATABASE "${database}"`);
  try {
    // With an image tag as argument the same run goes against that image; `--rm` removes the container it started.
    const image = process.argv[2];
    const container = `${process.env.YAARIAN_CONTAINER_PREFIX ?? "yaarian"}-${database}`;
    // The image runs as it is meant to be operated: nothing to write, no capability, no new privilege, 512 MB.
    const [command, args] = image === undefined
      ? [process.execPath, [fileURLToPath(new URL("../services/backend/dist/index.js", import.meta.url))]]
      : ["docker", ["run", "--rm", "--pull", "never", "--name", container, "--network", "host", "--read-only",
        "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", "512m", "--memory-swap", "512m",
        ...Object.keys(settings).flatMap((key) => ["--env", key]), image]];
    const server = spawn(command, args, {
      env: image === undefined ? settings : { ...process.env, ...settings }, stdio: ["ignore", "ignore", "inherit"],
    });
    const exited = new Promise<Exit>((resolve) => {
      server.on("exit", (code, signal) => resolve([code, signal]));
      server.on("error", () => resolve([null, "not_started"]));
    });
    await runThenStop(async () => {
      process.env.YAARIAN_E2E_BASE_URL = `http://127.0.0.1:${settings.PORT}`;
      await import("./e2e-consent-call.js");
    }, () => stopServer(server, exited, image === undefined ? undefined : container));
    console.log("PASS the built server closed on SIGTERM");
  } finally {
    // Only the database this run created, by its full name. A failure here must not replace the first error.
    await admin.query(`DROP DATABASE "${database}"`).catch(() => {
      console.error(`could not drop the database of this run: ${database}`);
      process.exitCode = 1;
    });
  }
} finally {
  await admin.end();
}
