import { startServer, buildApp } from "./app.js";

try {
  await startServer(buildApp(), Number(process.env.PORT ?? 3000));
} catch {
  process.stderr.write("startup_failed\n");
  process.exit(1);
}
