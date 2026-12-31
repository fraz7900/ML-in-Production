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

// The consent era barrier (consent/era.ts), the invitation, friend-calls, erasing and files settings and a Redis that
// does not answer (app.ts) fail startup with one of these fixed codes; the README names them.
const STARTUP_CODES = ["consent_era_behind", "consent_era_blocked", "invitation_setting_required",
  "friend_calls_setting_required", "friend_calls_need_livekit", "erasing_setting_required",
  "files_limit_setting_required", "files_not_built", "redis_unreachable", "port_in_use"];
function startupCode(error: unknown): string {
  const of = typeof error === "object" && error !== null
    ? error as { startupCode?: unknown; code?: unknown; syscall?: unknown } : {};
  // A port that another program holds (F-T-051-1356): only the error of our own `listen`, API or webhook.
  const code = of.code === "EADDRINUSE" && of.syscall === "listen" ? "port_in_use" : of.startupCode;
  return STARTUP_CODES.find((known) => known === code) ?? "startup_failed";
}

let configMissing = false;
try {
  const { buildApp, startServer } = await import("./app.js");
  const { commitOf, DeployEnvRequired, readConfig, startWarnings } = await import("./config.js");
  let config;
  try {
    // The executable never infers a deployment: NODE_ENV=test must not select the test configuration.
    if (process.env.DEPLOY_ENV === undefined) throw new DeployEnvRequired();
    config = readConfig();
    // A forgotten gate must not be an open one: staging and production say whether they ask for codes.
    if (config.invitationSettingMissing) throw Object.assign(new Error(), { startupCode: "invitation_setting_required" });
    if (config.friendCallsSettingMissing) throw Object.assign(new Error(), { startupCode: "friend_calls_setting_required" });
    if (config.friendCallsWithoutLiveKit) throw Object.assign(new Error(), { startupCode: "friend_calls_need_livekit" });
    if (config.erasingSettingMissing) throw Object.assign(new Error(), { startupCode: "erasing_setting_required" });
  } catch (error) {
    configMissing = error instanceof DeployEnvRequired;
    throw error;
  }
  const app = buildApp({ config, log: stdout, maintenance: true });
  await startServer(app, config.PORT);
  // Once it listens the log begins with the commit the image was built from (F-T-051-182), then the doubtful settings.
  // A start that fails writes its one word to stderr. Stdout may hold log lines before it: with no Redis,
  // `{"error":"internal"}`.
  stdout(`{"commit":"${commitOf(process.env.YAARIAN_COMMIT)}"}\n`);
  for (const code of startWarnings(config)) stdout(`{"error":"${code}"}\n`);

  const shutdown = () => {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    const exit = (code: number) => {
      setTimeout(() => process.exit(code), 2_000).unref();
      process.exitCode = code;
    };
    void app.close().then(() => exit(0), () => {
      stderr('{"error":"runtime_failed"}\n');
      exit(1);
    });
  };
  process.off("SIGINT", endStart);
  process.off("SIGTERM", endStart);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} catch (error) {
  stderr(`${configMissing ? "deploy_env_required" : startupCode(error)}\n`);
  process.exit(1);
}
