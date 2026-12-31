// Holds one port on 127.0.0.1 until it is ended, at most nine minutes. Usage: node hold.mjs <port>
import { createServer } from "node:net";
createServer().listen(Number(process.argv[2]), "127.0.0.1");
setTimeout(() => process.exit(0), 540_000);
