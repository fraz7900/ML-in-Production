// Stands for the alarm service on 127.0.0.1:27706. Writes each call to stdout. While the file `alarm-refuses` beside it holds
// a name (well, urgent, erasing), that address answers 500. Ends by itself after nine minutes. Usage: node alarm.mjs
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const refuses = fileURLToPath(new URL("alarm-refuses", import.meta.url));
createServer((request, response) => {
  const name = (request.url ?? "").slice(1);
  const refused = existsSync(refuses) && readFileSync(refuses, "utf8").split(/\s+/).includes(name);
  console.log(`called ${name} ${refused ? 500 : 200}`);
  response.writeHead(refused ? 500 : 200).end();
}).listen(27706, "127.0.0.1");
setTimeout(() => process.exit(0), 540_000);
