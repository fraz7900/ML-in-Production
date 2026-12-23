#!/usr/bin/env node
// Stand-in for expo. Listens on --port unless FAKE_METRO=never. FAKE_METRO=stubborn ignores SIGTERM.
import { createServer } from "node:net";
import { writeFileSync } from "node:fs";
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
writeFileSync(`${process.env.FAKE_STATE}/metro.pid`, String(process.pid));
console.log("Metro on 192.168.1.42 for AAA1SERIAL eyJhbGciOiJIUzI1NiJ9.abcdefghijkl.sig access_token=abc devkey");
if (process.env.FAKE_METRO === "grandchild") {
  const { spawn } = await import("node:child_process");
  const g = spawn("sleep", ["25"], { stdio: ["ignore", "inherit", "inherit"], detached: true });
  writeFileSync(`${process.env.FAKE_STATE}/grandchild.pid`, String(g.pid));
}
if (process.env.FAKE_METRO === "stubborn") process.on("SIGTERM", () => {});
if (process.env.FAKE_METRO === "never" || process.env.FAKE_METRO === "stubborn") setInterval(() => {}, 1000);
else createServer().listen(port, "127.0.0.1");
