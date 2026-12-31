// Stands for the alarm service on 127.0.0.1:27796. Writes each call to stdout. Ends by itself after nine minutes.
// Usage: node alarm.mjs
import { createServer } from "node:http";

createServer((request, response) => {
  console.log(`called ${(request.url ?? "").slice(1)}`);
  response.writeHead(200).end();
}).listen(27796, "127.0.0.1");
setTimeout(() => process.exit(0), 540_000);
