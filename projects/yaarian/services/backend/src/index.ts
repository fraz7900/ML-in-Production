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

try {
  const { buildApp, startServer } = await import("./app.js");
  const { readConfig } = await import("./config.js");
  const config = readConfig();
  const app = buildApp({ config, log: stdout, maintenance: true });
  await startServer(app, config.PORT);

  const shutdown = () => {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    void app.close().catch(runtimeFailed);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} catch {
  stderr("startup_failed\n");
  process.exit(1);
}
