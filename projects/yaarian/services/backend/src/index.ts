import { buildApp, startServer } from "./app.js";

await startServer(buildApp(), Number(process.env.PORT ?? 3000));
