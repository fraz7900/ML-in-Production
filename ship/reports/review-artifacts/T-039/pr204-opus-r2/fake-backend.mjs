// Stand-in for the backend child of the REAL withBackend. FAKE_BACKEND=never: /health is never ready.
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
writeFileSync(`${process.env.FAKE_STATE}/backend.pid`, String(process.pid));
createServer((_req, res) => {
  if (process.env.FAKE_BACKEND === "never") { res.destroy(); return; }
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ ok: true }));
}).listen(Number(process.env.PORT), "127.0.0.1");
