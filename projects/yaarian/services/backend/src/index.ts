// Install the final process output guard before loading any dependencies.
const stdout = process.stdout.write.bind(process.stdout);
const stderr = process.stderr.write.bind(process.stderr);
const discard: typeof process.stdout.write = (_chunk: string | Uint8Array, encoding?: BufferEncoding | ((error?: Error | null) => void),
  callback?: (error?: Error | null) => void) => {
  const done = typeof encoding === "function" ? encoding : callback;
  if (done) queueMicrotask(done);
  return true;
};
process.stdout.write = discard;
process.stderr.write = discard;

function runtimeFailed(): never {
  stderr('{"error":"runtime_failed"}\n');
  process.exit(1);
}
process.on("uncaughtException", runtimeFailed);
process.on("unhandledRejection", runtimeFailed);

// A stop during the start ends the process at once, as the signal itself would. Without a handler Linux ignores the
// signal for process 1, so a container would wait until it is killed. Each migration is one transaction.
const endStart = () => process.exit(0);
process.on("SIGINT", endStart);
process.on("SIGTERM", endStart);

// The consent era barrier (consent/era.ts) fails startup with one of these fixed codes; the README restore runbook names them.
const BARRIER_STARTUP_CODES = ["consent_era_behind", "consent_era_blocked"];
function startupCode(error: unknown): string {
  const code = typeof error === "object" && error !== null && "startupCode" in error ? error.startupCode : undefined;
  return BARRIER_STARTUP_CODES.find((known) => known === code) ?? "startup_failed";
}

let configMissing = false;
try {
  const { buildApp, startServer } = await import("./app.js");
  const { DeployEnvRequired, readConfig } = await import("./config.js");
  let config;
  try {
    // The executable never infers a deployment: NODE_ENV=test must not select the test configuration.
    if (process.env.DEPLOY_ENV === undefined) throw new DeployEnvRequired();
    config = readConfig();
  } catch (error) {
    configMissing = error instanceof DeployEnvRequired;
    throw error;
  }
  const app = buildApp({ config, log: stdout, maintenance: true });
  await startServer(app, config.PORT);

  const shutdown = () => {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    void app.close().catch(runtimeFailed);
  };
  process.off("SIGINT", endStart);
  process.off("SIGTERM", endStart);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} catch (error) {
  stderr(`${configMissing ? "deploy_env_required" : startupCode(error)}\n`);
  process.exit(1);
}
